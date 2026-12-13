import { EventEmitter } from 'node:events';
export class TikTokLiveConnection extends EventEmitter {
  async connect() {
    setTimeout(() => {
      this.emit('member', { user:{ id:'1', displayId:'bima', nickname:'Bima' } });
      this.emit('gift', { user:{ id:'2', nickname:'Cici' }, giftDetails:{ giftType:0, giftName:'Rose', diamondCount:1 }, repeatCount:1 });
      this.emit('follow', { user:{ id:'3', nickname:'Dina' } });
    }, 5);
    return { roomId:'test-room' };
  }
  async disconnect() { this.emit('disconnected'); }
}
