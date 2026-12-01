import { Inject } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
  WsException,
} from '@nestjs/websockets';
import type { AuthTokenPayload } from '@art-gallery/shared';
import { UserRole } from '@art-gallery/shared';
import type { Server, Socket } from 'socket.io';
import { resolveJwtSecret } from '../auth/auth.constants';
import { BiddingBroadcasterService } from './bidding-broadcaster.service';
import { BiddingService } from './bidding.service';

interface SocketUserData {
  user?: {
    userId: string;
    role: UserRole;
  };
}

@WebSocketGateway({
  namespace: '/auctions',
  cors: {
    origin: true,
    credentials: true,
  },
})
export class BiddingGateway implements OnGatewayInit, OnGatewayConnection {
  @WebSocketServer()
  server!: Server;

  constructor(
    @Inject(BiddingService) private readonly biddingService: BiddingService,
    @Inject(BiddingBroadcasterService)
    private readonly broadcaster: BiddingBroadcasterService,
    @Inject(JwtService) private readonly jwtService: JwtService,
    @Inject(ConfigService) private readonly configService: ConfigService,
  ) {}

  afterInit(server: Server): void {
    this.broadcaster.registerServer(server);
  }

  async handleConnection(client: Socket): Promise<void> {
    const authToken =
      typeof client.handshake.auth?.token === 'string' ? client.handshake.auth.token : undefined;
    const headerAuth = client.handshake.headers.authorization;
    const rawToken =
      authToken ??
      (typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')
        ? headerAuth.slice(7)
        : undefined);

    if (!rawToken) return;

    try {
      const payload = await this.jwtService.verifyAsync<AuthTokenPayload>(rawToken, {
        secret: resolveJwtSecret(this.configService, 'JWT_ACCESS_SECRET'),
      });
      if (payload.tokenType === 'access' && payload.sub) {
        (client.data as SocketUserData).user = {
          userId: payload.sub,
          role: payload.role,
        };
      }
    } catch {
      // Invalid tokens stay unauthenticated spectators and cannot place bids.
    }
  }

  @SubscribeMessage('auction:join')
  async handleJoin(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { artworkId: string },
  ): Promise<{ joined: boolean; room: string }> {
    if (!payload?.artworkId) {
      throw new WsException('artworkId is required.');
    }
    const room = `artwork:${payload.artworkId}`;
    await client.join(room);
    return { joined: true, room };
  }

  @SubscribeMessage('auction:leave')
  async handleLeave(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { artworkId: string },
  ): Promise<{ left: boolean }> {
    if (payload?.artworkId) {
      await client.leave(`artwork:${payload.artworkId}`);
    }
    return { left: true };
  }

  @SubscribeMessage('auction:place_bid')
  async handlePlaceBid(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { artworkId: string; amount: number },
  ): Promise<{ ok: boolean; error?: string; currentHighestBid?: number }> {
    const socketUser = (client.data as SocketUserData).user;
    if (!socketUser) {
      return { ok: false, error: 'Authentication required to place live bids.' };
    }
    if (socketUser.role !== UserRole.CUSTOMER) {
      return { ok: false, error: 'Forbidden: only CUSTOMER accounts can place bids.' };
    }

    try {
      const result = await this.biddingService.placeAuctionBid(
        payload.artworkId,
        socketUser.userId,
        Number(payload.amount),
      );
      return { ok: true, currentHighestBid: result.currentHighestBid };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unable to place bid.',
      };
    }
  }
}
