/**
 * Account configuration is the authority for potential financial emitters.
 * An empty ledger is never evidence that an external processor is inapplicable.
 * Disabled/revoked accounts remain relevant to historical recognition windows.
 * Unknown providers are conservatively included until scoped reconciliation
 * evidence proves their streams complete; capabilities alone cannot exclude one.
 */
export function financialSourceAccounts<T extends Record<string, any>>(
  connections: ReadonlyArray<Record<string, any>>,
  accounts: ReadonlyArray<T>,
  commercePlatforms: ReadonlyArray<string>,
) {
  const providerByConnection = new Map(connections.map(connection => [connection.id, connection.provider]));
  const commerce = accounts.filter(account => commercePlatforms.includes(providerByConnection.get(account.connection_id) ?? ''));
  const affiliates = accounts.filter(account => providerByConnection.get(account.connection_id) === 'everflow');
  const moneySources = accounts.filter(account => {
    const provider = providerByConnection.get(account.connection_id);
    // A commerce-capable account can also emit gateway adjustments for another
    // sale source. Without an authoritative scoped exclusion, keep it applicable.
    return provider !== undefined && provider !== 'everflow';
  });
  const relevantConnections = connections;
  const ambiguous = relevantConnections.some(connection =>
    !connection.provider || !accounts.some(account => account.connection_id === connection.id)) ||
    new Set(connections.map(connection => connection.id)).size !== connections.length ||
    new Set(accounts.map(account => account.id)).size !== accounts.length;
  return { commerce, affiliates, moneySources, ambiguous };
}
