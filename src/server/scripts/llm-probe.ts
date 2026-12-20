import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { z } from 'zod';
import { loadEnv } from '../src/config';
import { createLlm, type LlmPart } from '../src/llm';

// `npm run llm:probe -w src/server -- "<question>" [--audio <file>]`
// Checks the model behind the LLM_* keys in .env after a swap: one chat turn with a dummy tool (does it call tools and
// stream?), then one JSON draft from a sentence, or from a recorded file with --audio (does it hear?). It prints the
// answers and the tokens used, never the key, and never touches the database.

const USAGE = 'Usage: npm run llm:probe -w src/server -- "<question>" [--audio <file>]';
const AUDIO_TYPES: Record<string, string> = {
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.aac': 'audio/aac',
};

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const args = process.argv.slice(2);
let audioFile: string | null = null;
const audioAt = args.indexOf('--audio');
if (audioAt >= 0) {
  audioFile = args[audioAt + 1] ?? fail(USAGE);
  args.splice(audioAt, 2);
}
const question = args.join(' ').trim() || fail(USAGE);

loadEnv();
const llm = createLlm(process.env, fetch) ?? fail('LLM_PROVIDER is not set in .env.');
console.log(`Provider: ${llm.label} (audio ${llm.audio ? 'on' : 'off'})\n`);

const today = new Date().toISOString().slice(0, 10);

console.log(`1. Chat: ${question}`);
const tools = [
  {
    name: 'probe_today',
    description: "Today's date in YYYY-MM-DD.",
    parameters: z.object({}),
    run: async () => ({ today }),
  },
];
try {
  for await (const event of llm.chat({
    system: 'You are testing a connection. Use the tools you have when they help answer.',
    messages: [{ role: 'user', parts: [{ type: 'text', text: question }] }],
    tools,
    // Two turns: the tool call, then the last turn, where the tools stay declared but may not be called.
    maxSteps: 2,
  })) {
    if (event.type === 'text') process.stdout.write(event.delta);
    else if (event.type === 'tool') console.log(`\n[tool] ${event.name}`);
    else console.log(`\n[usage] in ${event.usage.inputTokens}, out ${event.usage.outputTokens}`);
  }
} catch (error) {
  fail(`\nChat failed: ${error instanceof Error ? error.message : String(error)}`);
}

const parts: LlmPart[] = audioFile
  ? [
      {
        type: 'audio',
        mimeType: AUDIO_TYPES[extname(audioFile).toLowerCase()] ?? fail(`Unknown audio type: ${audioFile}`),
        base64: readFileSync(audioFile).toString('base64'),
      },
    ]
  : [{ type: 'text', text: 'taksi 12 manat dünən' }];
console.log(`\n2. Draft from ${audioFile ?? '"taksi 12 manat dünən"'}`);
try {
  const { value, usage } = await llm.extract({
    system: `Turn what the person says about an expense into a draft. Today is ${today}. "heard" is what they said, word for word.`,
    parts,
    schema: z.object({
      heard: z.string().nullable(),
      amount: z.string().nullable(),
      currency: z.string().nullable(),
      note: z.string().nullable(),
    }),
  });
  console.log(JSON.stringify(value, null, 2));
  console.log(`[usage] in ${usage.inputTokens}, out ${usage.outputTokens}`);
} catch (error) {
  fail(`Draft failed: ${error instanceof Error ? error.message : String(error)}`);
}
