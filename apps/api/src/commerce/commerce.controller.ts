import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type {
  AddressDto,
  AuthenticatedUser,
  CartSummaryResponse,
  OrderResponse,
  ShippingEstimateBreakdown,
} from '@art-gallery/shared';
import { UserRole } from '@art-gallery/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CommerceService } from './commerce.service';
import {
  AddToCartDto,
  CheckoutOrderDto,
  CreateAddressDto,
  EstimateCartDto,
  UpdateCartItemDto,
} from './dto/commerce.dto';

@Controller('addresses')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class AddressesController {
  constructor(@Inject(CommerceService) private readonly commerceService: CommerceService) {}

  @Get()
  async listAddresses(@CurrentUser() customer: AuthenticatedUser): Promise<AddressDto[]> {
    return this.commerceService.listAddresses(customer.userId);
  }

  @Post()
  async createAddress(
    @CurrentUser() customer: AuthenticatedUser,
    @Body() dto: CreateAddressDto,
  ): Promise<AddressDto> {
    return this.commerceService.createAddress(customer.userId, dto);
  }

  @Delete(':addressId')
  async deleteAddress(
    @CurrentUser() customer: AuthenticatedUser,
    @Param('addressId', ParseUUIDPipe) addressId: string,
  ): Promise<{ deleted: boolean }> {
    return this.commerceService.deleteAddress(customer.userId, addressId);
  }
}

@Controller('cart')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class CartController {
  constructor(@Inject(CommerceService) private readonly commerceService: CommerceService) {}

  @Get()
  async getCart(
    @CurrentUser() customer: AuthenticatedUser,
    @Query('addressId') addressId?: string,
  ): Promise<CartSummaryResponse> {
    return this.commerceService.getCartSummary(customer.userId, addressId);
  }

  @Post('items')
  async addItem(
    @CurrentUser() customer: AuthenticatedUser,
    @Body() dto: AddToCartDto,
  ): Promise<CartSummaryResponse> {
    return this.commerceService.addToCart(customer.userId, dto);
  }

  @Patch('items/:artworkId')
  async updateItem(
    @CurrentUser() customer: AuthenticatedUser,
    @Param('artworkId', ParseUUIDPipe) artworkId: string,
    @Body() dto: UpdateCartItemDto,
  ): Promise<CartSummaryResponse> {
    return this.commerceService.updateCartItem(customer.userId, artworkId, dto);
  }

  @Delete('items/:artworkId')
  async removeItem(
    @CurrentUser() customer: AuthenticatedUser,
    @Param('artworkId', ParseUUIDPipe) artworkId: string,
  ): Promise<CartSummaryResponse> {
    return this.commerceService.removeCartItem(customer.userId, artworkId);
  }

  @Post('estimate')
  async estimateShipping(
    @CurrentUser() customer: AuthenticatedUser,
    @Body() dto: EstimateCartDto,
  ): Promise<ShippingEstimateBreakdown> {
    return this.commerceService.estimateShippingForCart(customer.userId, dto);
  }
}

@Controller('orders')
@UseGuards(JwtAuthGuard, RolesGuard)
export class OrdersController {
  constructor(@Inject(CommerceService) private readonly commerceService: CommerceService) {}

  @Post('checkout')
  @Roles(UserRole.CUSTOMER)
  async checkout(
    @CurrentUser() customer: AuthenticatedUser,
    @Body() dto: CheckoutOrderDto,
  ): Promise<OrderResponse> {
    return this.commerceService.checkoutCart(customer.userId, dto);
  }

  @Get()
  @Roles(UserRole.CUSTOMER)
  async listOrders(@CurrentUser() customer: AuthenticatedUser): Promise<OrderResponse[]> {
    return this.commerceService.listCustomerOrders(customer.userId);
  }

  @Get(':orderId')
  @Roles(UserRole.CUSTOMER, UserRole.ADMIN)
  async getOrder(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<OrderResponse> {
    return this.commerceService.getOrderById(orderId, actor.userId, actor.role);
  }

  @Post(':orderId/cancel')
  @Roles(UserRole.CUSTOMER)
  async cancelOrder(
    @CurrentUser() customer: AuthenticatedUser,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<OrderResponse> {
    return this.commerceService.cancelPendingOrder(orderId, customer.userId);
  }
}
