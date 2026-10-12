import type { NativeLanClientModule } from './index';

const unavailable: NativeLanClientModule = {
  beginRequest() {},
  async requestAsync() { throw new Error('Pinned native transport is available only in an Android build'); },
  cancelRequest() {},
};

export default unavailable;
