import type Provider from "oidc-provider";

import { createOidcProvider, type CreateOidcProviderOptions } from "./provider.js";

/**
 * Holds the active oidc-provider instance and rebuilds it after client changes.
 * Provider data lives in PostgreSQL, so replacing the instance does not lose
 * grants, sessions or tokens.
 */
export class OidcProviderManager {
  private currentProvider: Provider | undefined;

  constructor(private readonly options: CreateOidcProviderOptions) {}

  async initialize(): Promise<void> {
    this.currentProvider = await createOidcProvider(this.options);
  }

  get provider(): Provider {
    if (!this.currentProvider) {
      throw new Error("OIDC provider has not been initialized.");
    }

    return this.currentProvider;
  }

  async reload(): Promise<void> {
    this.currentProvider = await createOidcProvider(this.options);
  }
}
