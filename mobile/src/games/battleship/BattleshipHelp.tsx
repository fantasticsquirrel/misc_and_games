import React from 'react';
import { Copy } from '../../components/ui';

export function BattleshipHelp() {
  return <>
    <Copy>Place every ship without overlap, then choose Ready. Ships may touch. Classic uses a 10×10 board and five ships; Quick Fleet uses a 7×7 board and three ships.</Copy>
    <Copy>Players alternate one shot. Select a target on the grid or with the row and column picker, then choose Confirm. A miss is ○, a hit is ×, and a fully sunk ship is ■.</Copy>
    <Copy>Pass-and-play hides private boards between players. Reveal only after the device reaches the named player. Closing or backgrounding never fires, readies, or resigns.</Copy>
    <Copy>Offline computer levels use only the same shot results a player can see. A restored or interrupted computer waits for Resume computer.</Copy>
  </>;
}
