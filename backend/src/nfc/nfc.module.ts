import { Module } from '@nestjs/common';
import { NfcService } from './nfc.service';

@Module({
  providers: [NfcService],
  exports: [NfcService],
})
export class NfcModule {}
