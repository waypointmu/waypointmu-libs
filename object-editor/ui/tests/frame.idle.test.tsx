import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { FrameApp } from '../src/frame/App';
import { resetStores, useSessions, useUi } from '../src/state/stores';

beforeEach(() => resetStores());

describe('the screen is never blank', () => {
  it('with no view open it says what to do, and opens the Offline Code Editor for any world', async () => {
    useSessions.setState({ fg: 'w', order: ['w'], sessions: { w: { id: 'w', name: 'W', state: 'connected' } } as never });
    render(<FrameApp controller={{} as never} />);
    expect(screen.getByRole('status')).toHaveTextContent(/Offline Code Editor works for any world/);
    await userEvent.click(screen.getByRole('button', { name: 'Open the Offline Code Editor' }));
    expect(useUi.getState().view).toBe('umpp');
  });
  it('without a world the button is off and says why', () => {
    act(() => useSessions.setState({ fg: null, order: [], sessions: {} as never }));
    render(<FrameApp controller={{} as never} />);
    expect(screen.getByRole('button', { name: 'Open the Offline Code Editor' })).toBeDisabled();
    expect(screen.getByText(/Open a world first/)).toBeInTheDocument();
  });
});
