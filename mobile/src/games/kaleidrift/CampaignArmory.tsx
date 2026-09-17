import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  CAMPAIGN_ATTACKS,
  CAMPAIGN_TECH_TREE,
  campaignShieldSpec,
  campaignWeaponSpec,
  canPurchaseTech,
  displayCampaignAttack,
  nextTechCost,
  techRank,
  type CampaignAttack,
  type CampaignProgress,
  type CampaignTechNode,
} from './campaign';

function ArmoryButton({ label, text = label, onPress, disabled = false, secondary = false }: {
  label: string; text?: string; onPress: () => void; disabled?: boolean; secondary?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, secondary && styles.secondaryButton, disabled && styles.disabledButton, pressed && !disabled && styles.pressedButton]}>
    <Text maxFontSizeMultiplier={1.25} style={[styles.buttonText, secondary && styles.secondaryButtonText]}>{text}</Text>
  </Pressable>;
}

const countUnit = (attack: CampaignAttack) => attack === 'arc' ? 'Links' : attack === 'orbital' ? 'Satellites' : attack === 'spinLaser' ? 'Rays' : 'Projectiles';
const rate = (intervalMs: number) => Number((1000 / intervalMs).toFixed(1));
const nextRankProgress = (progress: CampaignProgress, id: string): CampaignProgress => ({
  ...progress, techRanks: { ...progress.techRanks, [id]: techRank(progress, id) + 1 },
});

function Upgrade({ node, title, preview, progress, onPurchase, unlock = false }: {
  node: CampaignTechNode; title: string; preview: string; progress: CampaignProgress; onPurchase: (id: string) => void; unlock?: boolean;
}) {
  const cost = nextTechCost(progress, node.id);
  const prerequisite = node.requires && techRank(progress, node.requires.id) < node.requires.rank
    ? CAMPAIGN_TECH_TREE.find(candidate => candidate.id === node.requires!.id)?.label : null;
  return <View style={styles.upgrade}>
    <View style={styles.trackHeading}>
      <Text style={styles.nodeTitle}>{title}</Text>
      {!unlock && <Text style={styles.rank}>Rank {techRank(progress, node.id)} / {node.costs.length}</Text>}
    </View>
    <Text style={styles.preview}>{preview}</Text>
    {cost == null ? <Text style={styles.owned}>Maxed</Text> : <>
      {prerequisite ? <Text style={styles.notice}>Requires {prerequisite}</Text>
        : progress.credits < cost ? <Text style={styles.notice}>Need {cost - progress.credits} more credits</Text> : null}
      <ArmoryButton label={`${unlock ? 'Unlock' : 'Upgrade'} · ${cost} credits — ${node.label}`} text={`${unlock ? 'Unlock' : 'Upgrade'} · ${cost} credits`}
        disabled={!canPurchaseTech(progress, node.id)} onPress={() => onPurchase(node.id)}/>
    </>}
  </View>;
}

export default function CampaignArmory({ visible, progress, onPurchase, onReset, onClose, onShow, onDismiss, headingRef }: {
  visible: boolean;
  progress: CampaignProgress;
  onPurchase: (id: string) => void;
  onReset: () => void;
  onClose: () => void;
  onShow: () => void;
  onDismiss: () => void;
  headingRef: React.Ref<Text>;
}) {
  const { width, height } = useWindowDimensions();
  const split = width >= 640 && width > height;
  const short = height < 420;
  const [section, setSection] = useState<'Weapons' | 'Defense' | 'Campaign options'>('Weapons');
  const [selected, setSelected] = useState<CampaignAttack | null>('pulse');
  const [details, setDetails] = useState(false);
  const [resetStep, setResetStep] = useState<0 | 1 | 2>(0);
  useEffect(() => {
    if (!visible) { setResetStep(0); setSection('Weapons'); setSelected('pulse'); setDetails(false); }
  }, [visible]);
  const cancelReset = () => setResetStep(0);
  const active = selected ?? 'pulse';
  const weapons = [...CAMPAIGN_ATTACKS].sort((a, b) => Number(progress.unlockedAttacks.includes(b)) - Number(progress.unlockedAttacks.includes(a)));
  const select = (attack: CampaignAttack) => { setSelected(!split && selected === attack ? null : attack); setDetails(false); };

  function weaponSelector(attack: CampaignAttack) {
    const owned = progress.unlockedAttacks.includes(attack);
    const expanded = split ? active === attack : selected === attack;
    return <Pressable accessibilityRole="button" accessibilityLabel={`Select ${displayCampaignAttack(attack)} — ${owned ? 'Owned' : `Locked · ${nextTechCost(progress, `${attack}-unlock`)} credits`}`}
      accessibilityState={split ? { selected: expanded } : { expanded }} onPress={() => select(attack)}
      style={({ pressed }) => [styles.selector, expanded && styles.selected, pressed && styles.pressedButton]}>
      <View style={styles.selectorCopy}>
        <Text style={styles.nodeTitle}>{displayCampaignAttack(attack)}</Text>
        <Text style={owned ? styles.owned : styles.rank}>{owned ? 'Owned' : `Locked · ${nextTechCost(progress, `${attack}-unlock`)} credits`}</Text>
      </View>
      <Text accessibilityElementsHidden importantForAccessibility="no" style={styles.chevron}>{split ? '›' : expanded ? '−' : '+'}</Text>
    </Pressable>;
  }

  function weaponDetail(attack: CampaignAttack) {
    const owned = progress.unlockedAttacks.includes(attack);
    const label = displayCampaignAttack(attack);
    const nodes = CAMPAIGN_TECH_TREE.filter(node => node.attack === attack);
    const spec = campaignWeaponSpec(progress, attack);
    return <View style={styles.detailContent}>
      {split && <Text accessibilityRole="header" style={styles.detailTitle}>{label} <Text style={owned ? styles.owned : styles.rank}>{owned ? '· Owned' : '· Locked'}</Text></Text>}
      {!owned ? <>
        <Text style={styles.copy}>Unlock {label} to upgrade count and fire rate.</Text>
        <Upgrade node={nodes.find(node => node.stat === 'unlock')!} title={label} unlock progress={progress} onPurchase={onPurchase}
          preview={`${countUnit(attack)}: ${spec.projectileCount} · ${rate(spec.intervalMs)} volleys/s`}/>
      </> : nodes.filter(node => node.stat !== 'unlock').map(node => {
        const maxed = nextTechCost(progress, node.id) == null;
        const next = campaignWeaponSpec(nextRankProgress(progress, node.id), attack);
        const preview = node.stat === 'count'
          ? `${countUnit(attack)}: ${spec.projectileCount}${maxed ? '' : ` → ${next.projectileCount}`}`
          : `Fire rate: ${rate(spec.intervalMs)}${maxed ? '' : ` → ${rate(next.intervalMs)}`} volleys/s`;
        return <Upgrade key={node.id} node={node} title={node.stat === 'count' ? 'Count' : 'Fire rate'} preview={preview} progress={progress} onPurchase={onPurchase}/>;
      })}
      <ArmoryButton label={`${details ? 'Hide details −' : 'Weapon details +'} — ${label}`} text={details ? 'Hide details −' : 'Weapon details +'} secondary onPress={() => setDetails(!details)}/>
      {details && <View style={styles.help}>
        {nodes.map(node => <Text key={node.id} style={styles.copy}>{node.detail}</Text>)}
      </View>}
    </View>;
  }

  function defense() {
    const shield = campaignShieldSpec(progress);
    const nodes = CAMPAIGN_TECH_TREE.filter(node => !node.attack);
    return <>
      <Text accessibilityRole="header" style={styles.detailTitle}>Aegis shield</Text>
      {!shield ? <>
        <Text style={styles.copy}>Unlock Aegis shield to upgrade capacity and recharge.</Text>
        <Upgrade node={nodes[0]!} title="Shield core" unlock preview="Shield hits: 0 → 1 · Recharge: 12 s" progress={progress} onPurchase={onPurchase}/>
      </> : <>
        <Text style={styles.owned}>Owned · Blocks incoming hits</Text>
        {nodes.slice(1).map(node => {
          const next = campaignShieldSpec(nextRankProgress(progress, node.id))!;
          const maxed = nextTechCost(progress, node.id) == null;
          const capacity = node.id === 'shield-capacity';
          const current = capacity ? shield.maxCharges : shield.regenerationIntervalMs / 1000;
          const upgraded = capacity ? next.maxCharges : next.regenerationIntervalMs / 1000;
          return <Upgrade key={node.id} node={node} title={capacity ? 'Capacity' : 'Recharge'} progress={progress} onPurchase={onPurchase}
            preview={`${capacity ? 'Shield hits' : 'Recharge'}: ${current}${maxed ? '' : ` → ${upgraded}`}${capacity ? '' : ' s'}`}/>;
        })}
      </>}
      <ArmoryButton label={`${details ? 'Hide details −' : 'Defense details +'} — Defense`} text={details ? 'Hide details −' : 'Defense details +'} secondary onPress={() => setDetails(!details)}/>
      {details && nodes.map(node => <Text key={node.id} style={styles.copy}>{node.detail}</Text>)}
    </>;
  }

  return <Modal transparent animationType="none" visible={visible} onShow={onShow} onDismiss={onDismiss} onRequestClose={() => resetStep ? cancelReset() : onClose()}>
    {visible && <SafeAreaView style={styles.safe}><View style={[styles.scrim, short && styles.shortScrim]}>
      <View testID="polygon-panic-campaign-armory" accessibilityViewIsModal style={[styles.dialog, split && styles.wideDialog]}>
        <View testID="armory-header" style={styles.header}>
          <View style={styles.headerCopy}>
            <Text ref={headingRef} accessibilityRole="header" accessibilityLabel={resetStep === 1 ? 'Reset campaign?' : resetStep === 2 ? 'Permanently erase campaign?' : 'Campaign armory'} maxFontSizeMultiplier={1.25} style={styles.title}>
              {resetStep === 1 ? 'Reset campaign?' : resetStep === 2 ? 'Erase campaign?' : 'Armory'}
            </Text>
            <Text style={styles.creditValue}>Credits: {progress.credits}</Text>
          </View>
          <ArmoryButton label={resetStep ? 'Cancel reset' : 'Done — close campaign armory'} text={resetStep ? 'Cancel' : 'Done'} secondary onPress={resetStep ? cancelReset : onClose}/>
        </View>
        {resetStep > 0 ? <ScrollView style={styles.body} contentContainerStyle={styles.scroll}>
          <Text style={styles.copy}>Campaign credits, weapons, upgrades and unlocked levels will be erased. Arcade scores, settings and other games are kept.</Text>
          {resetStep === 1 ? <ArmoryButton label="Continue to final confirmation" onPress={() => setResetStep(2)}/>
            : <ArmoryButton label="Erase campaign and start at level 1" onPress={() => { setResetStep(0); onReset(); }}/>}
        </ScrollView> : <>
          <View style={styles.tabs}>
            {(['Weapons', 'Defense', 'Campaign options'] as const).map(tab => <Pressable key={tab} accessibilityRole="button" accessibilityLabel={tab}
              accessibilityState={{ selected: section === tab }} onPress={() => { setSection(tab); setDetails(false); }}
              style={({ pressed }) => [styles.tab, section === tab && styles.selected, pressed && styles.pressedButton]}>
              <Text maxFontSizeMultiplier={1.2} style={styles.tabText}>{tab === 'Campaign options' ? 'Options' : tab}</Text>
            </Pressable>)}
          </View>
          {section === 'Weapons' ? split ? <View testID="armory-split" style={styles.split}>
            <ScrollView testID="armory-weapon-selector" style={styles.selectorPane} contentContainerStyle={styles.scroll}>
              <Text style={styles.copy}>All unlocked weapons fire together.</Text>
              {weapons.map(attack => <React.Fragment key={attack}>{weaponSelector(attack)}</React.Fragment>)}
            </ScrollView>
            <ScrollView key={active} testID="armory-weapon-detail" style={styles.body} contentContainerStyle={styles.scroll}>
              {weaponDetail(active)}
            </ScrollView>
          </View> : <ScrollView style={styles.body} contentContainerStyle={styles.scroll}>
            <Text style={styles.copy}>All unlocked weapons fire together.</Text>
            {weapons.map(attack => <View key={attack} style={styles.accordion}>
              {weaponSelector(attack)}
              {selected === attack && weaponDetail(attack)}
            </View>)}
          </ScrollView> : <ScrollView key={section} style={styles.body} contentContainerStyle={styles.scroll}>
            {section === 'Defense' ? defense() : <>
              <Text accessibilityRole="header" style={styles.detailTitle}>Campaign options</Text>
              <Text style={styles.copy}>Clear 1,000 escalating levels. All unlocked weapons fire together.</Text>
              <Text style={styles.copy}>Add-ons start at one quarter of Arcade fire rate. Rate rank 6 matches Arcade; rank 10 is twice as fast.</Text>
              <View style={styles.help}>
                <Text style={styles.nodeTitle}>Start over</Text>
                <Text style={styles.copy}>Erase Campaign progress only. Two confirmations required.</Text>
                <ArmoryButton label="Reset campaign progress" secondary onPress={() => setResetStep(1)}/>
              </View>
            </>}
          </ScrollView>}
        </>}
      </View>
    </View></SafeAreaView>}
  </Modal>;
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  scrim: { flex: 1, padding: 12, backgroundColor: 'rgba(1,5,15,0.76)', alignItems: 'center', justifyContent: 'center' },
  shortScrim: { padding: 6 },
  dialog: { width: '100%', maxWidth: 560, height: '100%', maxHeight: 760, minHeight: 0, padding: 12, borderRadius: 20, backgroundColor: '#102342', borderWidth: 1, borderColor: 'rgba(203,245,255,0.5)' },
  wideDialog: { maxWidth: 1000 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 8, flexShrink: 0 },
  headerCopy: { flex: 1, minWidth: 0 },
  title: { color: '#f5fbff', fontSize: 23, lineHeight: 28, fontWeight: '900' },
  creditValue: { color: '#fff6d3', fontSize: 16, lineHeight: 21, fontWeight: '800' },
  tabs: { flexDirection: 'row', gap: 6, paddingBottom: 8, flexShrink: 0 },
  tab: { flex: 1, minWidth: 48, minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(203,245,255,0.2)', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4 },
  tabText: { color: '#f5fbff', fontSize: 14, lineHeight: 19, fontWeight: '800' },
  body: { flex: 1, minWidth: 0, minHeight: 0 },
  scroll: { gap: 10, paddingBottom: 12 },
  split: { flex: 1, minHeight: 0, flexDirection: 'row', gap: 12 },
  selectorPane: { width: 190, flexGrow: 0, flexShrink: 0, minHeight: 0 },
  accordion: { gap: 8 },
  selector: { minHeight: 60, minWidth: 48, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, backgroundColor: 'rgba(5,13,31,0.52)', borderWidth: 1, borderColor: 'rgba(203,245,255,0.2)' },
  selectorCopy: { flex: 1, minWidth: 0 },
  selected: { backgroundColor: '#214668', borderColor: '#9bd9f0' },
  chevron: { color: '#dff4ff', fontSize: 22, fontWeight: '800' },
  detailContent: { gap: 10, minWidth: 0 },
  detailTitle: { color: '#f5fbff', fontSize: 19, lineHeight: 25, fontWeight: '900' },
  copy: { color: '#d4ebf7', fontSize: 14, lineHeight: 20 },
  upgrade: { gap: 8, padding: 10, borderRadius: 12, backgroundColor: 'rgba(5,13,31,0.52)', borderWidth: 1, borderColor: 'rgba(203,245,255,0.2)' },
  trackHeading: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' },
  nodeTitle: { color: '#f5fbff', fontSize: 16, lineHeight: 21, fontWeight: '800' },
  rank: { color: '#c2d8e8', fontSize: 13, lineHeight: 19 },
  owned: { color: '#a2f2ca', fontSize: 13, lineHeight: 19, fontWeight: '800' },
  preview: { color: '#effaff', fontSize: 16, lineHeight: 22, fontWeight: '700' },
  notice: { color: '#ffe597', fontSize: 14, lineHeight: 20 },
  help: { gap: 10, padding: 10, borderRadius: 12, backgroundColor: 'rgba(5,13,31,0.52)' },
  button: { minHeight: 48, minWidth: 48, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#4e9ec5' },
  secondaryButton: { backgroundColor: '#edfaff', borderWidth: 1, borderColor: '#9bd9f0' },
  disabledButton: { backgroundColor: '#7899ad' },
  pressedButton: { opacity: 0.78 },
  buttonText: { color: '#061523', fontWeight: '900', fontSize: 15, lineHeight: 20, textAlign: 'center' },
  secondaryButtonText: { color: '#092239' },
});
