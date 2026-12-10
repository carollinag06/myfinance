import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, router } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { api, Cartao, fotoUsuarioUrl, Orcamento, toAmount, Transacao } from '../../src/api';
import { formatDateBR } from '../../src/date';
import { subscribeTransactions } from '../../src/transactionEvents';
import { isRealized, newestCreatedFirst, paymentLabel, statusLabel } from '../../src/transactions';
import { EmptyState, InlineNotice, LoadingState, Panel, Screen, SectionTitle } from '../../src/ui';
import { useAuth } from '../../src/session';
import { colors } from '../../src/theme';

// Cores do cartão de saldo. Se quiser, mova para src/theme.
const HERO_BG = '#37204E';
const HERO_BORDER = '#69448B';
const HERO_TEXT = '#D8C6E9';

const currency = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const dateLabel = formatDateBR;

// Soma em centavos para não acumular erro de ponto flutuante.
const cents = (t: Transacao) => Math.round(toAmount(t.valor) * 100);
const sumReais = (items: Transacao[]) => items.reduce((sum, t) => sum + cents(t), 0) / 100;

export default function Dashboard() {
  const requestVersion = useRef(0);
  const { usuario } = useAuth();
  const [transactions, setTransactions] = useState<Transacao[]>([]);
  const [cards, setCards] = useState<Cartao[]>([]);
  const [budgets, setBudgets] = useState<Orcamento[]>([]);
  const [cardsFailed, setCardsFailed] = useState(false);
  const [budgetsFailed, setBudgetsFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [photoFailed, setPhotoFailed] = useState(false);
  const entrance = useRef(new Animated.Value(0)).current;
  const jaAnimou = useRef(false);

  const conteudoVisivel = !(loading && transactions.length === 0);

  // A animação roda quando o conteúdo aparece pela primeira vez (e não durante o loading).
  useEffect(() => {
    if (!conteudoVisivel || jaAnimou.current) return;
    jaAnimou.current = true;
    Animated.timing(entrance, {
      toValue: 1,
      duration: 320,
      useNativeDriver: true,
    }).start();
  }, [conteudoVisivel, entrance]);
  useEffect(() => () => entrance.stopAnimation(), [entrance]);

  useEffect(() => setPhotoFailed(false), [usuario?.foto]);

  const load = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setError('');
    const results = await Promise.allSettled([
      api.get<Transacao[]>('/transacoes'),
      api.get<Cartao[]>('/cartoes'),
      api.get<Orcamento[]>('/orcamentos'),
    ]);
    if (version !== requestVersion.current) return;
    const [tx, cardList, budgetList] = results;
    if (tx.status === 'fulfilled') setTransactions(tx.value);
    else setError(tx.reason instanceof Error ? tx.reason.message : 'Não foi possível carregar os lançamentos.');
    if (cardList.status === 'fulfilled') {
      setCards(cardList.value);
      setCardsFailed(false);
    } else {
      setCardsFailed(true);
    }
    if (budgetList.status === 'fulfilled') {
      setBudgets(budgetList.value);
      setBudgetsFailed(false);
    } else {
      setBudgetsFailed(true);
    }
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => subscribeTransactions(() => { void load(); }), [load]);
  useEffect(() => () => { requestVersion.current += 1; }, []);

  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const year = String(now.getFullYear());
  const current = transactions.filter((t) => t.data.slice(0, 7) === year + '-' + month);
  const realizedCurrent = current.filter(isRealized);
  const pendingCurrent = current.filter((t) => !isRealized(t));
  const income = sumReais(realizedCurrent.filter((t) => t.tipo === 'receita'));
  const expense = sumReais(realizedCurrent.filter((t) => t.tipo === 'despesa'));
  const available = transactions
    .filter(isRealized)
    .reduce((sum, t) => sum + (t.tipo === 'receita' ? 1 : -1) * cents(t), 0) / 100;
  const pendingIncome = sumReais(pendingCurrent.filter((t) => t.tipo === 'receita'));
  const pendingExpenses = sumReais(pendingCurrent.filter((t) => t.tipo === 'despesa'));
  const recent = [...transactions].sort(newestCreatedFirst).slice(0, 4);
  const photoUrl = photoFailed ? null : fotoUsuarioUrl(usuario?.foto);
  const primeiroNome = usuario?.nome?.trim().split(' ')[0];

  if (!conteudoVisivel) return <Screen><LoadingState /></Screen>;

  return (
    <Screen>
      <Animated.View
        style={[
          styles.content,
          { opacity: entrance, transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] },
        ]}
      >
        <View style={styles.headerRow}>
          <View>
            {primeiroNome ? (
              <>
                <Text style={styles.greetingSmall}>Olá,</Text>
                <Text style={styles.greetingName}>{primeiroNome}</Text>
              </>
            ) : (
              <Text style={styles.greetingName}>Olá!</Text>
            )}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Abrir perfil"
            onPress={() => router.push('/perfil')}
            style={({ pressed }) => [styles.avatar, pressed && styles.pressedSoft]}
          >
            {photoUrl ? (
              <Image testID="profile-photo" source={{ uri: photoUrl }} onError={() => setPhotoFailed(true)} style={styles.avatarImage} />
            ) : (
              <Ionicons name="person-outline" size={21} color={colors.primaryLight} />
            )}
          </Pressable>
        </View>

        {error ? (
          <>
            <InlineNotice>{error}</InlineNotice>
            <Pressable accessibilityRole="button" accessibilityLabel="Tentar carregar novamente" onPress={() => { void load(); }}>
              <Text style={styles.link}>Tentar novamente</Text>
            </Pressable>
          </>
        ) : null}

        <Panel style={styles.balancePanel}>
          <Text style={styles.balanceLabel}>Saldo disponível</Text>
          <Text adjustsFontSizeToFit numberOfLines={1} style={styles.balanceValue}>{currency(available)}</Text>
          <Text style={styles.balanceMonth}>{now.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Nova transação"
            onPress={() => router.push('/nova-transacao')}
            style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
          >
            <Ionicons name="add" size={23} color={colors.text} />
          </Pressable>
        </Panel>

        <View style={styles.row}>
          <Panel style={styles.summaryPanel}>
            <Ionicons name="arrow-down-circle-outline" size={23} color={colors.success} />
            <Text style={styles.summaryLabel}>Receitas</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.summaryValue}>{currency(income)}</Text>
          </Panel>
          <Panel style={styles.summaryPanel}>
            <Ionicons name="arrow-up-circle-outline" size={23} color={colors.danger} />
            <Text style={styles.summaryLabel}>Despesas</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.summaryValue}>{currency(expense)}</Text>
          </Panel>
        </View>

        <Panel>
          <Text style={styles.forecastTitle}>Previsto para este mês</Text>
          <Text style={styles.forecastText}>A receber: {currency(pendingIncome)} · A pagar: {currency(pendingExpenses)}</Text>
          <Text style={styles.forecastNote}>O saldo disponível considera somente receitas recebidas e despesas pagas até hoje.</Text>
        </Panel>

        <SectionTitle
          action={
            <Pressable accessibilityRole="button" accessibilityLabel="Ver todas as transações" onPress={() => router.push('/transacoes')}>
              <Text style={styles.link}>Ver todas</Text>
            </Pressable>
          }
        >
          Lançamentos recentes
        </SectionTitle>
        <Panel>
          {recent.length === 0 ? (
            <EmptyState label="Seus lançamentos aparecerão aqui." />
          ) : (
            recent.map((item) => {
              const isIncome = item.tipo === 'receita';
              const payment = paymentLabel(item);
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={'Editar ' + item.descricao}
                  onPress={() => router.push({ pathname: '/nova-transacao', params: { id: String(item.id) } })}
                  style={({ pressed }) => [styles.item, pressed && { backgroundColor: colors.surfaceLight }]}
                >
                  <View style={[styles.itemIcon, { backgroundColor: isIncome ? colors.successSoft : colors.dangerSoft }]}>
                    <Ionicons name={isIncome ? 'arrow-down' : 'arrow-up'} size={18} color={isIncome ? colors.success : colors.danger} />
                  </View>
                  <View style={styles.itemInfo}>
                    <Text numberOfLines={1} style={styles.itemTitle}>{item.descricao}</Text>
                    <Text style={styles.itemMeta}>
                      {item.categoria?.nome || 'Sem categoria'} · {dateLabel(item.data)}{payment ? ' · ' + payment : ''} · {statusLabel(item)}
                    </Text>
                  </View>
                  <Text style={[styles.itemValue, { color: isIncome ? colors.success : colors.text }]}>
                    {isIncome ? '+ ' : '- '}{currency(toAmount(item.valor))}
                  </Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.muted} />
                </Pressable>
              );
            })
          )}
        </Panel>

        <SectionTitle>Visão geral</SectionTitle>
        <View style={styles.row}>
          <Pressable accessibilityRole="button" accessibilityLabel="Abrir cartões" onPress={() => router.push('/cartoes')} style={styles.flex}>
            <Panel style={styles.overviewPanel}>
              <Ionicons name="card-outline" size={24} color={colors.primaryLight} />
              <Text style={styles.overviewValue}>{cardsFailed ? '–' : cards.length}</Text>
              <Text style={styles.summaryLabelPlain}>{cardsFailed ? 'Cartões indisponíveis' : 'Cartões'}</Text>
            </Panel>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Abrir orçamentos" onPress={() => router.push('/orcamentos')} style={styles.flex}>
            <Panel style={styles.overviewPanel}>
              <Ionicons name="pie-chart-outline" size={24} color={colors.warning} />
              <Text style={styles.overviewValue}>{budgetsFailed ? '–' : budgets.length}</Text>
              <Text style={styles.summaryLabelPlain}>{budgetsFailed ? 'Orçamentos indisponíveis' : 'Orçamentos'}</Text>
            </Panel>
          </Pressable>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Ver análises mensais" onPress={() => router.push('/analises')}>
          <Panel style={styles.analysisPanel}>
            <Ionicons name="stats-chart-outline" size={22} color={colors.primaryLight} />
            <Text style={styles.analysisText}>Ver análises mensais</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Panel>
        </Pressable>
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: 14 },
  row: { flexDirection: 'row', gap: 11 },
  link: { color: colors.primaryLight },
  pressed: { opacity: 0.7 },
  pressedSoft: { opacity: 0.75 },

  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  greetingSmall: { color: colors.muted, fontSize: 13, letterSpacing: 0.3 },
  greetingName: { color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.5 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.surfaceLight,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImage: { width: 46, height: 46, borderRadius: 23 },

  balancePanel: { backgroundColor: HERO_BG, borderColor: HERO_BORDER, paddingVertical: 21 },
  balanceLabel: { color: HERO_TEXT, fontSize: 13, fontWeight: '600', letterSpacing: 0.2 },
  balanceValue: { color: colors.text, fontSize: 31, fontWeight: '800', letterSpacing: -0.7, marginTop: 2, paddingRight: 38 },
  balanceMonth: { color: HERO_TEXT, fontSize: 12, marginTop: 2, textTransform: 'capitalize' },
  addButton: {
    position: 'absolute',
    right: 16,
    bottom: 17,
    padding: 9,
    borderRadius: 13,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },

  summaryPanel: { flex: 1, padding: 14 },
  summaryLabel: { color: colors.muted, fontSize: 12, marginTop: 6 },
  summaryLabelPlain: { color: colors.muted, fontSize: 12 },
  summaryValue: { color: colors.text, fontSize: 16, fontWeight: '700', marginTop: 3 },

  forecastTitle: { color: colors.text, fontWeight: '700' },
  forecastText: { color: colors.muted, fontSize: 12 },
  forecastNote: { color: colors.muted, fontSize: 12 },

  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 9,
    paddingHorizontal: 4,
    borderRadius: 12,
  },
  itemIcon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  itemInfo: { flex: 1, minWidth: 0 },
  itemTitle: { color: colors.text, fontWeight: '600' },
  itemMeta: { color: colors.muted, fontSize: 12, marginTop: 3 },
  // Sem maxWidth e sem cortar: o valor nunca fica escondido; a descrição é que encolhe.
  itemValue: { fontWeight: '700', fontSize: 13, flexShrink: 0 },

  overviewPanel: { alignItems: 'center' },
  overviewValue: { color: colors.text, fontSize: 20, fontWeight: '800', marginTop: 5 },

  analysisPanel: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 13 },
  analysisText: { color: colors.text, flex: 1, fontWeight: '700' },
});