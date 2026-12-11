import { Component, type ReactNode } from 'react';
import { TileError } from './TileError';

type TileBoundaryProps = {
  title: string;
  /** The tile's data: when it changes, a tile that threw gets another try. */
  data: unknown;
  onRetry: () => void;
  retrying: boolean;
  children: ReactNode;
};

/** Keeps a tile that throws while rendering from taking the rest of Home with it. */
export class TileBoundary extends Component<TileBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(prev: TileBoundaryProps) {
    if (this.state.failed && prev.data !== this.props.data) this.setState({ failed: false });
  }

  render() {
    const { title, onRetry, retrying, children } = this.props;
    if (!this.state.failed) return children;
    return <TileError title={title} error="failed" onRetry={onRetry} retrying={retrying} />;
  }
}
