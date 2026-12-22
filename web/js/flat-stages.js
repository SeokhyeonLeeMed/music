// 2D 무대 만들기(무대 id → 그림)
import { FlatStage } from './flat.js';
import { FlatSeoul } from './flat-seoul.js';
import { FlatLake, FlatCove } from './flat-nature.js';
import { FlatTurntable, FlatCassette } from './flat-decks.js';

export function makeFlat(id, root, cb, o = {}) {
  return new FlatStage(root, cb, id === 'live' ? new FlatSeoul(o) : id === 'mix' ? new FlatCove() : id === 'turntable' ? new FlatTurntable() : id === 'cassette' ? new FlatCassette() : new FlatLake(id));
}
