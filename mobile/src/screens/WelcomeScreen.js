import React, { useEffect, useRef, useState } from 'react'
import {
  Animated,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native'
import SafeAreaView from '../platform/PlatformSafeArea'
import GlassSurface from '../components/ui/GlassSurface'
import Icon from '../components/ui/icons/Icon'
import { Text } from '../components/ui/Typography'
import { FONT_FAMILY } from '../lib/fonts'

const PAGE_COUNT = 4

function Mark({ icon, c }) {
  return (
    <View style={[s.mark, { backgroundColor: c.softGreen }]}>
      <Icon name={icon} size={23} color={c.green} />
    </View>
  )
}

function Heading({ kicker, title, copy, c }) {
  return (
    <View style={s.heading}>
      <Text style={[s.kicker, { color: c.green }]}>{kicker}</Text>
      <Text style={[s.title, { color: c.ink }]}>{title}</Text>
      <Text style={[s.copy, { color: c.muted }]}>{copy}</Text>
    </View>
  )
}

function Overview({ c, theme }) {
  return (
    <GlassSurface colorScheme={theme} variant="card" style={s.card}>
      <View style={s.between}>
        <View>
          <Text style={[s.label, { color: c.muted }]}>THIS MONTH</Text>
          <Text style={[s.balance, { color: c.ink }]}>GHS 4,280.00</Text>
        </View>
        <Mark icon="insights" c={c} />
      </View>
      <View style={s.statRow}>
        <Pill icon="arrow-down-left" label="Income" value="+ 5,600" c={c} />
        <Pill icon="arrow-up-right" label="Spent" value="− 1,320" c={c} red />
      </View>
      <View style={[s.chart, { backgroundColor: c.track }]}>
        {[38, 61, 47, 78, 64, 96, 70].map((height, i) => (
          <View
            key={i}
            style={[s.bar, { height: `${height}%`, backgroundColor: i === 5 ? c.green : c.chart }]}
          />
        ))}
      </View>
    </GlassSurface>
  )
}

function Pill({ icon, label, value, c, red }) {
  const color = red ? c.red : c.green
  return (
    <View style={s.pillGroup}>
      <View style={[s.pill, { backgroundColor: red ? c.softRed : c.softGreen }]}>
        <Icon name={icon} size={14} color={color} />
        <Text style={[s.pillText, { color }]}>{label}</Text>
      </View>
      <Text style={[s.statValue, { color: c.ink }]}>{value}</Text>
    </View>
  )
}

function Capture({ c, theme }) {
  const rows = [
    ['food', 'Lunch with friends', 'GHS 75.00', 'Food'],
    ['transport', 'Ride home', 'GHS 22.00', 'Transport'],
  ]
  return (
    <View style={s.captureWrap}>
      <GlassSurface colorScheme={theme} variant="card" style={s.receiptCard}>
        {rows.map((row, i) => (
          <React.Fragment key={row[1]}>
            <View style={s.receiptRow}>
              <Mark icon={row[0]} c={c} />
              <View style={s.receiptText}>
                <Text style={[s.receiptName, { color: c.ink }]}>{row[1]}</Text>
                <Text style={[s.meta, { color: c.muted }]}>Today · {row[3]}</Text>
              </View>
              <Text style={[s.amount, { color: c.ink }]}>{row[2]}</Text>
            </View>
            {i === 0 && <View style={[s.divider, { backgroundColor: c.line }]} />}
          </React.Fragment>
        ))}
      </GlassSurface>
      <View style={[s.scanChip, { backgroundColor: c.green }]}>
        <Icon name="reports" size={18} color="#fff" />
        <Text style={s.scanText}>Scan a receipt</Text>
      </View>
    </View>
  )
}

function Budget({ c, theme }) {
  return (
    <GlassSurface colorScheme={theme} variant="card" style={s.card}>
      <View style={s.between}>
        <View>
          <Text style={[s.label, { color: c.muted }]}>YOUR FOOD BUDGET</Text>
          <Text style={[s.cardTitle, { color: c.ink }]}>Food & dining</Text>
        </View>
        <Mark icon="food" c={c} />
      </View>
      <View style={s.budgetLine}>
        <Text style={[s.budgetAmount, { color: c.ink }]}>GHS 425</Text>
        <Text style={[s.ofAmount, { color: c.muted }]}> of GHS 650</Text>
      </View>
      <View style={[s.progress, { backgroundColor: c.track }]}>
        <View style={[s.progressFill, { backgroundColor: c.green }]} />
      </View>
      <View style={s.between}>
        <Text style={[s.remaining, { color: c.green }]}>GHS 225 left</Text>
        <Text style={[s.meta, { color: c.muted }]}>14 days to go</Text>
      </View>
    </GlassSurface>
  )
}

function Goal({ c, theme }) {
  return (
    <GlassSurface colorScheme={theme} variant="card" style={s.goalCard}>
      <View style={[s.goalCircle, { borderColor: c.green }]}>
        <View style={[s.goalInner, { backgroundColor: c.softGreen }]}>
          <Text style={[s.goalPercent, { color: c.green }]}>72%</Text>
        </View>
      </View>
      <View style={s.goalCopyWrap}>
        <Text style={[s.label, { color: c.muted }]}>SAVING FOR</Text>
        <Text style={[s.cardTitle, { color: c.ink }]}>A new beginning</Text>
        <Text style={[s.goalSmall, { color: c.muted }]}>GHS 3,600 of GHS 5,000</Text>
        <View style={[s.goalProgress, { backgroundColor: c.track }]}>
          <View style={[s.goalFill, { backgroundColor: c.green }]} />
        </View>
      </View>
    </GlassSurface>
  )
}

export default function WelcomeScreen({ theme = 'light', onContinue }) {
  const { width } = useWindowDimensions()
  const scrollRef = useRef(null)
  const [fade] = useState(() => new Animated.Value(0))
  const [page, setPage] = useState(0)
  const dark = theme === 'dark'
  const c = dark
    ? {
        ink: '#edf3ef',
        muted: '#9aaca3',
        green: '#8bd3aa',
        background: '#111a16',
        softGreen: 'rgba(139,211,170,0.16)',
        softRed: 'rgba(239,168,159,0.14)',
        red: '#efa89f',
        line: 'rgba(237,243,239,0.13)',
        track: 'rgba(139,211,170,0.14)',
        chart: 'rgba(139,211,170,0.35)',
        glow: 'rgba(139,211,170,0.16)',
      }
    : {
        ink: '#182622',
        muted: '#58675f',
        green: '#176b50',
        background: '#e7eeea',
        softGreen: 'rgba(23,107,80,0.10)',
        softRed: 'rgba(196,89,83,0.10)',
        red: '#b44f4a',
        line: 'rgba(24,38,34,0.09)',
        track: 'rgba(23,107,80,0.10)',
        chart: 'rgba(23,107,80,0.30)',
        glow: 'rgba(216,237,171,0.67)',
      }
  useEffect(() => {
    const animation = Animated.timing(fade, { toValue: 1, duration: 300, useNativeDriver: true })
    animation.start()
    return () => animation.stop()
  }, [fade])
  const next = () => {
    if (page === PAGE_COUNT - 1) return onContinue()
    scrollRef.current?.scrollTo({ x: (page + 1) * width, animated: true })
  }
  const slides = [
    <View key="overview" style={[s.slide, { width }]}>
      <View style={s.heroSpace} />
      <Heading
        c={c}
        kicker="MONEY, MADE CLEARER"
        title={'Your money.\nA clearer perspective.'}
        copy="Less second-guessing. More confidence. Bring spending, budgets, and goals into one thoughtful space."
      />
      <Overview c={c} theme={theme} />
    </View>,
    <View key="capture" style={[s.slide, { width }]}>
      <View style={s.topMark}>
        <Mark icon="plus" c={c} />
      </View>
      <Heading
        c={c}
        kicker="EVERYDAY MONEY, ORGANIZED"
        title={'Capture it\nwhile it’s fresh.'}
        copy="Add an expense in seconds, scan a receipt, or enter a whole invoice at once. The details stay easy to find."
      />
      <Capture c={c} theme={theme} />
    </View>,
    <View key="budget" style={[s.slide, { width }]}>
      <View style={s.topMark}>
        <Mark icon="budgets" c={c} />
      </View>
      <Heading
        c={c}
        kicker="A PLAN THAT FEELS LIKE YOU"
        title={'Spend with\na little more ease.'}
        copy="Build budgets around your real life and see exactly what is available before the next decision."
      />
      <Budget c={c} theme={theme} />
    </View>,
    <View key="goal" style={[s.slide, { width }]}>
      <View style={s.topMark}>
        <Mark icon="goals" c={c} />
      </View>
      <Heading
        c={c}
        kicker="MAKE YOUR NEXT THING HAPPEN"
        title={'Small steps\nbecome progress.'}
        copy="Turn the things you’re saving for into something visible, practical, and closer every day."
      />
      <Goal c={c} theme={theme} />
    </View>,
  ]
  return (
    <SafeAreaView style={[s.safe, { backgroundColor: c.background }]}>
      <StatusBar
        barStyle={dark ? 'light-content' : 'dark-content'}
        backgroundColor={c.background}
      />
      <View pointerEvents="none" style={[s.glow, { backgroundColor: c.glow }]} />
      <Animated.View style={[s.content, { opacity: fade }]}>
        <View style={s.topline}>
          <View style={[s.brandMark, { backgroundColor: c.green }]}>
            <Icon name="overview" size={22} color="#fff" />
          </View>
          <Text style={[s.brand, { color: c.ink }]}>
            Spend<Text style={{ color: c.green }}>Wise</Text>
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Skip introduction"
            hitSlop={12}
            onPress={onContinue}
          >
            <Text style={[s.skip, { color: c.muted }]}>Skip</Text>
          </Pressable>
        </View>
        <ScrollView
          ref={scrollRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          bounces={false}
          onMomentumScrollEnd={(event) =>
            setPage(Math.round(event.nativeEvent.contentOffset.x / width))
          }
          style={s.scroller}
        >
          {slides}
        </ScrollView>
        <View style={s.footer}>
          <View
            accessibilityRole="progressbar"
            accessibilityLabel={`Introduction page ${page + 1} of ${PAGE_COUNT}`}
            style={s.dots}
          >
            {Array.from({ length: PAGE_COUNT }).map((_, index) => (
              <View
                key={index}
                style={[
                  s.dot,
                  { backgroundColor: index === page ? c.green : c.line },
                  index === page && s.dotActive,
                ]}
              />
            ))}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              page === PAGE_COUNT - 1 ? 'Get started with SpendWise' : 'Continue introduction'
            }
            onPress={next}
            style={[s.continue, { backgroundColor: c.green }]}
          >
            <Text style={s.continueText}>
              {page === PAGE_COUNT - 1 ? 'Get started' : 'Continue'}
            </Text>
            <Icon name="arrow-right" size={19} color="#fff" />
          </Pressable>
        </View>
      </Animated.View>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  safe: { flex: 1 },
  glow: { position: 'absolute', width: 440, height: 440, borderRadius: 220, right: -210, top: 94 },
  content: { flex: 1 },
  topline: {
    height: 69,
    paddingHorizontal: 25,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  brandMark: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: { fontFamily: FONT_FAMILY.heading, fontSize: 22, fontWeight: '700', letterSpacing: -1 },
  skip: { marginLeft: 'auto', fontSize: 13, fontWeight: '700' },
  scroller: { flex: 1 },
  slide: { paddingHorizontal: 25 },
  heroSpace: { height: '9%' },
  topMark: { marginTop: '8%' },
  mark: { width: 48, height: 48, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  heading: { marginTop: 20 },
  kicker: { fontSize: 10, fontWeight: '700', letterSpacing: 1.35, marginBottom: 13 },
  title: {
    fontFamily: FONT_FAMILY.heading,
    fontSize: 34,
    lineHeight: 40,
    fontWeight: '600',
    letterSpacing: -1.4,
  },
  copy: { marginTop: 13, maxWidth: 355, fontSize: 14, lineHeight: 21 },
  card: { borderRadius: 25, padding: 20, marginTop: 30 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontSize: 9, fontWeight: '700', letterSpacing: 1.1 },
  balance: {
    marginTop: 6,
    fontFamily: FONT_FAMILY.heading,
    fontSize: 25,
    fontWeight: '600',
    letterSpacing: -0.8,
  },
  statRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 22 },
  pillGroup: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 9,
  },
  pillText: { fontSize: 10, fontWeight: '700' },
  statValue: { fontSize: 10, fontWeight: '700' },
  chart: {
    height: 58,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 9,
    marginTop: 20,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  bar: { flex: 1, borderRadius: 5 },
  captureWrap: { marginTop: 31, paddingBottom: 12 },
  receiptCard: { borderRadius: 24, padding: 16 },
  receiptRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  receiptText: { flex: 1 },
  receiptName: { fontSize: 13, fontWeight: '700' },
  meta: { marginTop: 3, fontSize: 10 },
  amount: { fontFamily: FONT_FAMILY.heading, fontSize: 13, fontWeight: '600' },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 13 },
  scanChip: {
    alignSelf: 'center',
    marginTop: -7,
    borderRadius: 15,
    minHeight: 46,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    elevation: 4,
  },
  scanText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  cardTitle: {
    marginTop: 6,
    fontFamily: FONT_FAMILY.heading,
    fontSize: 19,
    fontWeight: '600',
    letterSpacing: -0.5,
  },
  budgetLine: { flexDirection: 'row', alignItems: 'baseline', marginTop: 26 },
  budgetAmount: {
    fontFamily: FONT_FAMILY.heading,
    fontSize: 28,
    fontWeight: '600',
    letterSpacing: -0.8,
  },
  ofAmount: { fontSize: 12 },
  progress: { height: 10, overflow: 'hidden', borderRadius: 6, marginTop: 13 },
  progressFill: { width: '65%', height: '100%', borderRadius: 6 },
  remaining: { marginTop: 12, fontSize: 11, fontWeight: '700' },
  goalCard: {
    borderRadius: 25,
    marginTop: 31,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
  },
  goalCircle: { width: 92, height: 92, borderRadius: 46, borderWidth: 8, padding: 7 },
  goalInner: { flex: 1, borderRadius: 39, alignItems: 'center', justifyContent: 'center' },
  goalPercent: { fontFamily: FONT_FAMILY.heading, fontSize: 19, fontWeight: '700' },
  goalCopyWrap: { flex: 1 },
  goalSmall: { marginTop: 6, fontSize: 11, lineHeight: 16 },
  goalProgress: { height: 7, borderRadius: 6, marginTop: 14, overflow: 'hidden' },
  goalFill: { width: '72%', height: '100%', borderRadius: 6 },
  footer: { paddingHorizontal: 25, paddingTop: 10, paddingBottom: 22 },
  dots: {
    height: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  dotActive: { width: 22 },
  continue: {
    minHeight: 56,
    marginTop: 10,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  continueText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
    paddingVertical: 17,
    paddingHorizontal: 28,
  },
})
