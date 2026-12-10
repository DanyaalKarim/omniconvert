import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { ThemeProvider } from '@/components/layout/ThemeProvider';
import { SessionProvider } from '@/components/layout/SessionProvider';
import { ToastProvider } from '@/components/ui/Toast';

/** Renders inside the same providers as the app layout. */
export function renderApp(ui: ReactElement) {
  return render(
    <ThemeProvider>
      <SessionProvider>
        <ToastProvider>{ui}</ToastProvider>
      </SessionProvider>
    </ThemeProvider>
  );
}
