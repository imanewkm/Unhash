/** Erreur de cohérence détectée avant d'écrire en base. */
export class NormalizationError extends Error {
  override readonly name = "NormalizationError";
}

/** Le bloc existe déjà en base avec un autre hash : la chaîne a divergé. */
export class BlockConflictError extends Error {
  override readonly name = "BlockConflictError";

  constructor(readonly blockNumber: bigint) {
    super(`A different hash is already stored for block ${blockNumber}`);
  }
}

/** L'état attendu est absent ou incohérent avec l'opération demandée. */
export class StoreStateError extends Error {
  override readonly name = "StoreStateError";
}

/** La chaîne ou l'état indexé ne respecte pas l'invariant attendu par la synchro. */
export class SyncError extends Error {
  override readonly name = "SyncError";
}

/** Le déploiement ou l'contract artifact est absent, illisible ou incohérent. */
export class ContractAbiError extends Error {
  override readonly name = "ContractAbiError";
}
