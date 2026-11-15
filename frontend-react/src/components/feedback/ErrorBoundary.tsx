import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

interface Props {
  children: ReactNode;
  /** 'page': one screen failed, the shell (navigation, assistant) keeps working. 'app': last resort around everything. */
  scope?: 'page' | 'app';
  /** When this value changes (the route), a failed boundary resets automatically. */
  resetKey?: string;
}
interface State { error: Error | null }

/**
 * Isolates a render failure so one broken screen cannot blank the whole application. The error is NOT swallowed: it is reported with console.error
 * (the existing error-reporting path) and shown to the user with recovery actions.
 */
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State { return { error }; }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`LearnSight ${this.props.scope ?? 'page'} error:`, error, info.componentStack);
  }

  componentDidUpdate(prev: Props): void {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const app = this.props.scope === 'app';
    return (
      <div role="alert" className={cn('mx-auto max-w-xl rounded-xl border border-red-200 bg-white p-6 text-center shadow-card', app ? 'mt-24' : 'mt-8')}>
        <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-lg bg-red-50 text-red-700"><AlertTriangle className="h-5 w-5" aria-hidden="true" /></span>
        <h1 className="text-lg font-semibold text-slate-900">{app ? 'LearnSight ran into a problem' : 'This page could not be shown'}</h1>
        <p className="mt-1 text-sm text-slate-600">{app ? 'Please reload the page. Your saved work is kept on the server.' : 'The rest of LearnSight still works. Try again, or go back to the dashboard.'}</p>
        <p className="mt-3 break-words rounded-md bg-slate-50 px-3 py-2 text-left font-mono text-xs text-slate-700">{error.message || 'Unknown error'}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {app
            ? <Button onClick={() => window.location.reload()}>Reload</Button>
            : <><Button onClick={() => this.setState({ error: null })}>Try again</Button><a href="/" className={buttonVariants({ variant: 'outline' })}>Go to the dashboard</a></>}
        </div>
      </div>
    );
  }
}
