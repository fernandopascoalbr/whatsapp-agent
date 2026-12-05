import { Module } from '@nestjs/common';
import { type Config, CONFIG } from '../shared/config.js';
import { NoticesStore } from './notices-store.js';

@Module({
  providers: [
    {
      provide: NoticesStore,
      inject: [CONFIG],
      useFactory: (config: Config) => new NoticesStore(config.dataDir),
    },
  ],
  exports: [NoticesStore],
})
export class StorageModule {}
