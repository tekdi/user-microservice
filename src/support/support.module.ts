import { Module } from '@nestjs/common';
import { SupportController } from './support.controller';
import { SupportKeycloakService } from './support-keycloak.service';
import { SupportService } from './support.service';

/** Support sign-in ("login as user") for the admin portal; off unless SUPPORT_SIGNIN_ENABLED=true. */
@Module({
  controllers: [SupportController],
  providers: [SupportService, SupportKeycloakService],
})
export class SupportModule {}
