import { Controller, Get, Inject } from '@nestjs/common';
import type { CategoryNode } from '@art-gallery/shared';
import { TaxonomyAxis } from '@art-gallery/shared';
import { PrismaService } from '../prisma/prisma.service';

@Controller('categories')
export class CategoriesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async listCategories(): Promise<CategoryNode[]> {
    const categories = await this.prisma.category.findMany({
      orderBy: [{ taxonomyAxis: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
    });

    return categories.map((cat) => ({
      categoryId: cat.categoryId,
      parentId: cat.parentId,
      name: cat.name,
      slug: cat.slug,
      taxonomyAxis: cat.taxonomyAxis as TaxonomyAxis,
      description: cat.description,
      sortOrder: cat.sortOrder,
    }));
  }
}
