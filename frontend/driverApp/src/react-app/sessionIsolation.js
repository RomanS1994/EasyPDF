// Reset user-specific state atomically when the authenticated identity changes.
export const sessionIdentity = state => state?.auth?.user?.id || null;
export function isIdentityChange(action, previous) {
  return action.type === 'auth/clearSession' ||
    (action.type === 'auth/setSession' && sessionIdentity(previous) !== (action.payload?.user?.id || null));
}
export function isolateSessionReducer(combinedReducer, resetKeys) {
  return (state, action) => {
    const next = combinedReducer(state, action);
    if (!state || !isIdentityChange(action, state)) return next;
    const initial = combinedReducer(undefined, { type: '@@session/reset' });
    return { ...next, ...Object.fromEntries(resetKeys.map(key => [key, initial[key]])) };
  };
}
export function sessionIsolationMiddleware(resetAction, clearPrivateStorage) {
  return ({ getState, dispatch }) => next => action => {
    const changed = isIdentityChange(action, getState());
    if (changed) clearPrivateStorage();
    const result = next(action);
    if (changed) dispatch(resetAction());
    return result;
  };
}
