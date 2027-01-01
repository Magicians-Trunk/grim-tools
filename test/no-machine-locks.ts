/**
 * No test opens a real socket: each lock of a project is free, and the test's own. A test of the lock
 * says what the call gives.
 */
import { vi } from 'vite-plus/test';

/** The call that takes a lock. */
type Take = typeof import('scriv-tools/machine-lock').takeMachineLock;

vi.mock('scriv-tools/machine-lock', () => ({
  takeMachineLock: vi.fn<Take>(() => Promise.resolve({ release: () => Promise.resolve() })),
}));
