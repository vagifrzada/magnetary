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

  /** Try again gives the tile another go at once: a refetch that brings back equal data would not change `data`. */
  private retry = () => {
    this.setState({ failed: false });
    this.props.onRetry();
  };

  render() {
    const { title, retrying, children } = this.props;
    if (!this.state.failed) return children;
    return <TileError title={title} error="failed" onRetry={this.retry} retrying={retrying} />;
  }
}
