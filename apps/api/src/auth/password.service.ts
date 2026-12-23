import argon2 from 'argon2';
import type { PasswordHashingConfig } from '../config/config.js';

export class PasswordHasher {
  private dummyHash?: Promise<string>;

  constructor(private readonly options: PasswordHashingConfig) {}

  hash(password: string): Promise<string> {
    return argon2.hash(password, { type: argon2.argon2id, ...this.options });
  }

  verify(hash: string, password: string): Promise<boolean> {
    return argon2.verify(hash, password);
  }

  /**
   * Spends the same time as a real check. Used when the email is unknown, so
   * response time does not reveal which emails have an account.
   */
  async verifyDummy(password: string): Promise<false> {
    this.dummyHash ??= this.hash('dummy password for timing');
    await argon2.verify(await this.dummyHash, password);
    return false;
  }
}
