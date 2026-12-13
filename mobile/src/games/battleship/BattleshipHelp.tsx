import React from 'react';
import { Copy } from '../../components/ui';

export function BattleshipHelp() {
  return <>
    <Copy>Select a ship and tap the board to preview its position. A quick double-tap on the same cell rotates the preview. Rotate is also available as an explicit control. Confirm ship saves that ship; Ready separately locks the complete fleet. Ships may touch but cannot overlap or cross the edge.</Copy>
    <Copy>On small boards, choose Zoom in for larger cells. The arrows move the view without moving the ship. Full board returns to the whole fleet without saving your preview.</Copy>
    <Copy>Classic uses a 10×10 board and five ships; Quick Fleet uses a 7×7 board and three ships.</Copy>
    <Copy>Players alternate one shot. Tap the opponent board, then choose Confirm shot. The smaller board below shows your fleet. A miss is ○, a hit is ×, and a fully sunk ship is ■.</Copy>
    <Copy>Pass-and-play hides private boards between players. Reveal only after the device reaches the named player. Closing or backgrounding never fires, readies, or resigns.</Copy>
    <Copy>Offline computer levels use only the same shot results a player can see. A restored or interrupted computer waits for Resume computer.</Copy>
  </>;
}
