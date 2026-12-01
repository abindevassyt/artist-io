import { Injectable } from '@nestjs/common';
import type {
  AuctionBidPlacedPayload,
  AuctionClosedPayload,
  BidOfferEventResponse,
} from '@art-gallery/shared';
import type { Server } from 'socket.io';

@Injectable()
export class BiddingBroadcasterService {
  private server: Server | null = null;

  registerServer(server: Server): void {
    this.server = server;
  }

  emitBidPlaced(payload: AuctionBidPlacedPayload): void {
    if (!this.server) return;
    this.server.to(`artwork:${payload.artworkId}`).emit('auction:bid_placed', payload);
  }

  emitAuctionClosed(payload: AuctionClosedPayload): void {
    if (!this.server) return;
    this.server.to(`artwork:${payload.artworkId}`).emit('auction:closed', payload);
  }

  emitOfferUpdated(artworkId: string, offer: BidOfferEventResponse): void {
    if (!this.server) return;
    this.server.to(`artwork:${artworkId}`).emit('offer:updated', { artworkId, offer });
  }
}
