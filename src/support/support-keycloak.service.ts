import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import * as qs from 'qs';
import { getKeycloakAdminToken } from '@utils/keycloak.adapter.util';

const TOKEN_EXCHANGE = 'urn:ietf:params:oauth:grant-type:token-exchange';

export interface ExchangedToken {
  accessToken: string;
  /** Keycloak session id of the new token; the middleware recognises the support session by it */
  sid: string;
  /** Seconds the token itself lives (Keycloak's realm setting, normally far longer than a support session) */
  tokenSeconds: number;
}

/**
 * The two Keycloak calls of a support session. Kept apart so the rules in SupportService can be tested without Keycloak.
 * Token exchange was proven on QA: the service client (client_credentials) exchanges its own token for one of the
 * requested user. No password is used and no refresh token is kept.
 */
@Injectable()
export class SupportKeycloakService {
  constructor(private readonly configService: ConfigService) {}

  private get tokenUrl(): string {
    return `${this.configService.get('KEYCLOAK')}realms/${this.configService.get('KEYCLOAK_REALM')}/protocol/openid-connect/token`;
  }

  private get client() {
    return {
      client_id: this.configService.get('KEYCLOAK_CLIENT_ID'),
      client_secret: this.configService.get('KEYCLOAK_CLIENT_SECRET'),
    };
  }

  /** A token for `userId` (a Keycloak user id, the same as the Users.userId). Only the access token is returned. */
  async exchangeForUser(userId: string): Promise<ExchangedToken> {
    const subject = await axios.post(
      this.tokenUrl,
      qs.stringify({ ...this.client, grant_type: 'client_credentials' }),
      { timeout: 15000 }
    );
    const exchanged = await axios.post(
      this.tokenUrl,
      qs.stringify({
        ...this.client,
        grant_type: TOKEN_EXCHANGE,
        subject_token: subject.data.access_token,
        requested_subject: userId,
      }),
      { timeout: 15000 }
    );
    const accessToken: string = exchanged.data.access_token;
    const payload = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64').toString());
    const sid: string = payload.sid || payload.session_state;
    if (!sid || payload.sub !== userId) {
      throw new Error('Keycloak returned a token for a different user or without a session id');
    }
    return { accessToken, sid, tokenSeconds: Number(payload.exp) - Number(payload.iat) };
  }

  /** Ends one Keycloak session (not the user's other sessions). Best effort: the caller ignores a failure. */
  async endSession(sid: string): Promise<void> {
    const admin = await getKeycloakAdminToken();
    const token = admin?.data?.access_token;
    if (!token) return;
    await axios.delete(
      `${this.configService.get('KEYCLOAK')}admin/realms/${this.configService.get('KEYCLOAK_REALM')}/sessions/${sid}`,
      { headers: { Authorization: `Bearer ${token}` }, timeout: 10000 }
    );
  }
}
