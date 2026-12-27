import { CalculatorCosts, CalculatorInputs } from '@magnetary/shared';
import { useMemo, useState } from 'react';
import { useMe } from '../../../lib/me';
import { readStorage, writeStorage } from '../../../lib/storage';
import { compute, DEFAULT_COSTS, DEFAULT_INPUTS } from './compute';
import { patched } from './format';

type Kept = { inputs: CalculatorInputs; costs: CalculatorCosts };

/** What this person last had in the calculator on this device; a part that can't be read starts over. */
function readKept(key: string): Kept {
  let kept: { inputs?: unknown; costs?: unknown } | null = null;
  try {
    kept = JSON.parse(readStorage(key) ?? 'null');
  } catch {
    // Starts over.
  }
  const inputs = CalculatorInputs.safeParse(kept?.inputs);
  const costs = CalculatorCosts.safeParse(kept?.costs);
  return { inputs: inputs.data ?? DEFAULT_INPUTS, costs: costs.data ?? DEFAULT_COSTS };
}

/** The calculator's fields, costs and answer. `tradingBalance` ('' for none) is the balance until one is typed. */
export function useCalculator(tradingBalance: string) {
  const key = `magnetary.calculator.${useMe().id}`;
  const [kept, setKept] = useState(() => readKept(key));
  const { inputs } = kept;
  const costs = useMemo(
    () => (kept.costs.balance.trim() === '' ? { ...kept.costs, balance: tradingBalance } : kept.costs),
    [kept.costs, tradingBalance],
  );
  const calculation = useMemo(() => compute(inputs, costs), [inputs, costs]);

  function keep(next: Kept) {
    setKept(next);
    writeStorage(key, JSON.stringify(next));
  }

  return {
    inputs,
    /** With the balance in effect. */
    costs,
    /** As typed in the settings. */
    typedCosts: kept.costs,
    calculation,
    change: (patch: Partial<CalculatorInputs>) =>
      keep({ inputs: patched(inputs, patch, calculation), costs: kept.costs }),
    /** Puts all the fields at once, as they are. */
    replace: (next: CalculatorInputs) => keep({ inputs: next, costs: kept.costs }),
    changeCosts: (patch: Partial<CalculatorCosts>) => keep({ inputs, costs: { ...kept.costs, ...patch } }),
  };
}

export type Calculator = ReturnType<typeof useCalculator>;
