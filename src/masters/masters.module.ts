import { Module } from '@nestjs/common';
import { OrganisationController } from './organisation.controller';
import { OrganisationService } from './organisation.service';
import { BranchController } from './branch.controller';
import { BranchService } from './branch.service';
import { RoleMasterController } from './role.controller';
import { RoleService } from './role.service';
/** Swadhaar admin portal: Org, Branch and Role Management (no deletes; deactivate). */
@Module({
  controllers: [OrganisationController, BranchController, RoleMasterController],
  providers: [OrganisationService, BranchService, RoleService],
})
export class MastersModule {}
