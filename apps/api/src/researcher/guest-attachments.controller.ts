import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ActorType } from '@prisma/client';
import { createHash } from 'node:crypto';
import { AttachmentsService } from '../attachments/attachments.service.js';
import { GuestCommitAttachmentDto, GuestReserveAttachmentDto } from '../attachments/dto/attachment.dto.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { GuestReportsService } from '../reports/guest-reports.service.js';

/**
 * Files from a researcher without an account (FR-3.5b). Reading needs the private tracking link; adding also
 * needs a fresh signature from the report's own key, over the file's hash.
 */
@Public()
@Controller('v1/reports/:id/guest/attachments')
export class GuestAttachmentsController {
  constructor(
    private readonly guests: GuestReportsService,
    private readonly attachments: AttachmentsService,
  ) {}

  @Get()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async list(@Param('id', new ParseUUIDPipe()) id: string, @Headers('x-guest-token') token?: string) {
    const guest = await this.guests.resolveGuest(id, token);
    return this.attachments.listAttachments(guest.organizationId, id, null, undefined, { type: ActorType.GUEST, guestActorId: guest.guestActorId });
  }

  @Post('reserve')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async reserve(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: GuestReserveAttachmentDto,
    @Headers('x-guest-token') token?: string,
    @Headers('x-guest-signature') signature?: string,
  ) {
    const guest = await this.guests.consumeGuestProof(id, token, signature, {
      action: 'RESERVE_ATTACHMENT',
      payloadSha256: dto.ciphertextSha256.toLowerCase(),
      stateVersion: dto.stateVersion,
      nonce: dto.nonce,
      issuedAt: dto.issuedAt,
      expiresAt: dto.expiresAt,
    });
    return this.attachments.reserveUpload(guest.organizationId, id, null, undefined, dto, { type: ActorType.GUEST, guestActorId: guest.guestActorId });
  }

  @Post('commit')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async commit(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: GuestCommitAttachmentDto,
    @Headers('x-guest-token') token?: string,
    @Headers('x-guest-signature') signature?: string,
  ) {
    const guest = await this.guests.consumeGuestProof(id, token, signature, {
      action: 'COMMIT_ATTACHMENT',
      // The signature covers the reservation, the encrypted name and the wrapped file key together.
      payloadSha256: createHash('sha256').update(`${dto.reservationId}\n${dto.originalFilenameCiphertext}\n${dto.encryptedFileKeyPacket}`, 'utf8').digest('hex'),
      stateVersion: dto.stateVersion,
      nonce: dto.nonce,
      issuedAt: dto.issuedAt,
      expiresAt: dto.expiresAt,
    });
    return this.attachments.commitAttachment(guest.organizationId, id, null, undefined, dto, { type: ActorType.GUEST, guestActorId: guest.guestActorId });
  }
}
