import { Controller, Get } from '@nestjs/common';
import { healthy, type HealthResponse } from '@orkivo/shared';

@Controller('health')
export class HealthController {
  @Get()
  check(): HealthResponse {
    return healthy('api');
  }
}
