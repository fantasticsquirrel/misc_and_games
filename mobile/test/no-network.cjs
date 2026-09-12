// Test infrastructure only; never open Expo's import-time Metro socket.
global.WebSocket = class DeterministicJestWebSocket {
  constructor(url) { this.url = url; }
  close() {}
  send() {}
  addEventListener() {}
  removeEventListener() {}
};
const { NativeModules } = require('react-native');
NativeModules.SourceCode = { getConstants: () => ({ scriptURL: 'http://127.0.0.1:8081/index.bundle' }) };
