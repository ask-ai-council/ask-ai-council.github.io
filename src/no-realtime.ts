/** This website does not use Supabase's live channels, so their code is left out of the download. */
export class RealtimeClient {
  setAuth() { return Promise.resolve(); }
  channel(): never { throw new Error('Live channels are not part of this website.'); }
  getChannels() { return []; }
  removeChannel() { return Promise.resolve('ok'); }
  removeAllChannels() { return Promise.resolve([]); }
  connect() {} disconnect() {}
}
export class RealtimeChannel {}
export class RealtimePresence {}
export class WebSocketFactory {}
