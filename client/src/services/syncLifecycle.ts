import type { AuthSession } from './auth'
import { syncManager } from './syncManager'

export function synchronizeWhenSessionAvailable(
  session: AuthSession | null,
  online = navigator.onLine
): void {
  if (session && online) {
    void syncManager.syncForActiveSession()
  }
}
