import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  CAMPAIGN_TECH_TREE,
  campaignWeaponSpec,
  canPurchaseTech,
  displayCampaignAttack,
  nextTechCost,
  techRank,

  type CampaignProgress,
} from './campaign';

function ArmoryButton({ label, onPress, disabled = false, secondary = false }: { label: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.button, secondary && styles.secondaryButton, disabled && styles.disabledButton, pressed && !disabled && styles.pressedButton]}>
    <Text maxFontSizeMultiplier={1.25} style={[styles.buttonText, secondary && styles.secondaryButtonText]}>{label}</Text>
  </Pressable>;
}

export default function CampaignArmory({
  visible,
  progress,
  onPurchase,

  onReset,
  onClose,
  onShow,
  onDismiss,
  headingRef,
}: {
  visible: boolean;
  progress: CampaignProgress;
  onPurchase: (id: string) => void;

  onReset: () => void;
  onClose: () => void;
  onShow: () => void;
  onDismiss: () => void;
  headingRef: React.Ref<Text>;
}) {
  const [resetStep, setResetStep] = useState<0 | 1 | 2>(0);
  useEffect(() => { if (!visible) setResetStep(0); }, [visible]);
  const cancelReset = () => setResetStep(0);
  return <Modal transparent animationType="none" visible={visible} onShow={onShow} onDismiss={onDismiss} onRequestClose={() => resetStep ? cancelReset() : onClose()}>
    {visible && <SafeAreaView style={styles.safe}><View style={styles.scrim}><View testID="polygon-panic-campaign-armory" accessibilityViewIsModal style={styles.dialog}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator>
        {resetStep > 0 ? <>
          <Text ref={headingRef} accessibilityRole="header" style={styles.title}>{resetStep === 1 ? 'Reset campaign?' : 'Permanently erase campaign?'}</Text>
          <Text style={styles.copy}>Campaign credits, weapons, upgrades and unlocked levels will be erased. Arcade scores, settings and other games are kept.</Text>
          <ArmoryButton label="Cancel reset" secondary onPress={cancelReset}/>
          {resetStep === 1
            ? <ArmoryButton label="Continue to final confirmation" onPress={() => setResetStep(2)}/>
            : <ArmoryButton label="Erase campaign and start at level 1" onPress={() => { setResetStep(0); onReset(); }}/>}
        </> : <>
        <Text ref={headingRef} accessibilityRole="header" style={styles.title}>Campaign armory</Text>
        <Text style={styles.copy}>Clear 1,000 escalating levels. Every unlocked weapon fires alongside Pulse. Upgrade count and fire rate separately; add-ons begin at one quarter of Arcade speed, match it at speed rank 6, and exceed it afterward.</Text>
        <View style={styles.credit}><Text style={styles.creditLabel}>CREDITS</Text><Text style={styles.creditValue}>Credits: {progress.credits}</Text></View>
        <Text style={styles.equipped}>Active together: {progress.unlockedAttacks.map(displayCampaignAttack).join(' + ')}</Text>
        {CAMPAIGN_TECH_TREE.map(node => {
          const rank = techRank(progress, node.id);
          const nextCost = nextTechCost(progress, node.id);
          const complete = nextCost == null;
          const spec = node.attack ? campaignWeaponSpec(progress, node.attack) : null;
          const unit = node.attack === 'arc' ? 'link' : node.attack === 'orbital' ? 'satellite' : 'projectile';
          return <View key={node.id} style={styles.node}>
            <Text style={styles.nodeTitle}>{node.label} · Rank {rank} / {node.costs.length}</Text>
            <Text style={styles.nodeCopy}>{node.detail}</Text>
            {spec && <Text style={styles.nodeCopy}>{spec.projectileCount} {unit}{spec.projectileCount === 1 ? '' : 's'} · every {spec.intervalMs} ms</Text>}
            {!complete && <ArmoryButton label={`Buy ${node.label} — ${nextCost} credits`} disabled={!canPurchaseTech(progress, node.id)} onPress={() => onPurchase(node.id)}/>}

          </View>;
        })}
        <ArmoryButton label="Close campaign armory" secondary onPress={onClose}/>
        <ArmoryButton label="Reset campaign progress" secondary onPress={() => setResetStep(1)}/>
        </>}
      </ScrollView>
    </View></View></SafeAreaView>}
  </Modal>;
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scrim: { flex: 1, padding: 16, backgroundColor: 'rgba(1,5,15,0.76)', alignItems: 'center', justifyContent: 'center' },
  dialog: { width: '100%', maxWidth: 520, maxHeight: '100%', padding: 18, borderRadius: 20, backgroundColor: '#102342', borderWidth: 1, borderColor: 'rgba(203,245,255,0.5)' },
  scroll: { gap: 12, paddingBottom: 2 },
  title: { color: '#f5fbff', fontSize: 27, lineHeight: 34, fontWeight: '900' },
  copy: { color: '#d4ebf7', fontSize: 16, lineHeight: 22 },
  credit: { padding: 12, gap: 3, borderRadius: 12, backgroundColor: 'rgba(255,216,107,0.12)', borderWidth: 1, borderColor: 'rgba(255,216,107,0.48)' },
  creditLabel: { color: '#ffe597', fontSize: 10, lineHeight: 13, fontWeight: '900', letterSpacing: 1 },
  creditValue: { color: '#fff6d3', fontSize: 20, lineHeight: 25, fontWeight: '900' },
  equipped: { color: '#dff4ff', fontSize: 15, lineHeight: 20, fontWeight: '800' },
  node: { gap: 8, padding: 12, borderRadius: 14, backgroundColor: 'rgba(5,13,31,0.52)', borderWidth: 1, borderColor: 'rgba(203,245,255,0.2)' },
  nodeTitle: { color: '#f5fbff', fontSize: 16, lineHeight: 21, fontWeight: '900' },
  nodeCopy: { color: '#d4ebf7', fontSize: 14, lineHeight: 19 },
  button: { minHeight: 48, borderRadius: 13, paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#4e9ec5' },
  secondaryButton: { backgroundColor: '#edfaff', borderWidth: 1, borderColor: '#9bd9f0' },
  disabledButton: { opacity: 0.45 },
  pressedButton: { opacity: 0.78 },
  buttonText: { color: '#061523', fontWeight: '900', fontSize: 15, lineHeight: 20, textAlign: 'center' },
  secondaryButtonText: { color: '#092239' },
});
