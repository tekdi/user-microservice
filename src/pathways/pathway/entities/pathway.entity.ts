import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from "typeorm";

export enum PathwayType {
  STANDARD = 'STANDARD',
  VOLUNTEER = 'VOLUNTEER',
}

@Entity("pathways")
@Index(["key"], { unique: true })
@Index(["is_active"])
@Index(["display_order"])
@Index(["type"])
@Index(["type", "subtype"])
@Index(["tenantId", "is_active"])
export class Pathway {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  /**
   * The tenant that owns the pathway (sql/029_pathway_tenant.up.sql). Every read and write is scoped to the
   * request's tenantid header, so tenants sharing this service never see or change each other's pathways.
   * NULL only for rows the backfill could not place; no tenant sees those.
   */
  @Column({ type: 'uuid', nullable: true })
  tenantId: string | null;

  @Column({ type: "varchar", length: 50, unique: true, nullable: false })
  key: string;

  @Column({ type: "varchar", length: 100, nullable: false })
  name: string;

  @Column({ type: "text", nullable: true })
  description: string | null;

  @Column('text', { array: true, nullable: true, default: [] })
  tags: string[] | null;

  @Column({ type: "int", nullable: false })
  display_order: number;

  @Column({ type: "boolean", default: true, nullable: false })
  is_active: boolean;

  @Column({ type: 'text', nullable: true })
  image_url: string | null;

  @Column({ type: 'varchar', length: 50, default: PathwayType.STANDARD, nullable: false })
  type: PathwayType;

  @Column({ type: 'boolean', default: false, nullable: false })
  allow_multiple_active: boolean;

  @Column({ type: 'varchar', length: 50, nullable: true })
  subtype: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  volunteer_valid_until: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  application_opening_date: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  application_closing_date: Date | null;

  @Column({ type: "date", nullable: true })
  notification_date: Date | null;

  @CreateDateColumn({
    type: "timestamp",
    default: () => "CURRENT_TIMESTAMP",
  })
  created_at: Date;

  @UpdateDateColumn({
    type: 'timestamp',
    default: () => 'CURRENT_TIMESTAMP',
    onUpdate: 'CURRENT_TIMESTAMP',
  })
  updated_at: Date;

  @Column({ type: 'uuid', nullable: true })
  created_by: string | null;

  @Column({ type: 'uuid', nullable: true })
  updated_by: string | null;
}
