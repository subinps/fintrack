import { useState, useEffect, useRef } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useGetInvestments, useAddInvestment, useEditInvestment } from '../hooks/useQueries';
import { useAccountDeletion } from './AccountDeleteDialog';
import { usePortfolioAnalytics } from '../hooks/useFinance';
import { Plus, TrendingUp, TrendingDown, DollarSign, PieChart, Edit, Trash2, ArrowLeft, ChevronRight } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import { useRefreshAllPrices, useCachedMarketData, useLookupSymbol, useSearchTickers, type SymbolProfile, type TickerMatch } from '../hooks/useMarketData';
import type { Account } from '../hooks/useQueries';

const TICKER_PATTERN = /^[A-Z0-9.\-^]{1,16}$/;

/** Yahoo quote types in the words a person uses, so a row never reads "mutualfund". */
const INSTRUMENT_LABELS: Record<string, string> = {
  EQUITY: 'equity',
  ETF: 'ETF',
  MUTUALFUND: 'mutual fund',
  CRYPTOCURRENCY: 'crypto',
  INDEX: 'index',
  CURRENCY: 'currency',
  FUTURE: 'future',
};

function instrumentLabel(type: string): string {
  return INSTRUMENT_LABELS[type.toUpperCase()] ?? type.toLowerCase().replace(/_/g, ' ');
}
const TICKER_EXAMPLES = ['RELIANCE.NS', 'BTC-USD', '0P0000YWL1.BO'];

import { LedgerViewDialog } from './LedgerViewDialog';
import { PageHelpButton } from '@/components/system/PageGuide';
import { PortfolioPanel } from './PortfolioPanel';
import { formatINR } from '../lib/finance';

export function InvestmentsTab() {
  const { data: investments, isLoading } = useGetInvestments();
  const portfolio = usePortfolioAnalytics();
  const addInvestment = useAddInvestment();
  const editInvestment = useEditInvestment();
  const { requestDelete: requestDeleteInvestment, dialog: deleteDialog } = useAccountDeletion();
  const refreshAllPrices = useRefreshAllPrices();
  const { getPrice, getError } = useCachedMarketData();

  const [open, setOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editingInvestment, setEditingInvestment] = useState<Account | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    subType: 'stock',
    amount: '',
    symbol: '',
    units: '',
  });
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const lookupSymbol = useLookupSymbol();
  const [profile, setProfile] = useState<SymbolProfile | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const tickerValid = formData.symbol.length === 0 || TICKER_PATTERN.test(formData.symbol);

  const [tickerSearch, setTickerSearch] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchActive, setSearchActive] = useState(0);
  const tickerSearchResults = useSearchTickers(searchTerm);
  const tickerMatches = tickerSearchResults.data ?? [];

  useEffect(() => {
    const timer = setTimeout(() => setSearchTerm(tickerSearch), 250);
    return () => clearTimeout(timer);
  }, [tickerSearch]);

  useEffect(() => {
    setSearchActive(0);
  }, [tickerSearchResults.dataUpdatedAt]);

  // Ledger Dialog State
  const [ledgerDialog, setLedgerDialog] = useState<{ open: boolean; accountId: number | null; accountName: string }>({
    open: false,
    accountId: null,
    accountName: '',
  });

  const refreshAttempts = useRef<{ [symbol: string]: number }>({});

  useEffect(() => {
    if (!investments || investments.length === 0) return;

    const checkAndRefreshPrices = () => {
      const now = Date.now();
      const symbolsToRefresh: { symbol: string; accountId: number }[] = [];

      investments.forEach(inv => {
        if (inv.symbol) {
          const lastUpdate = inv.lastMarketUpdate ? new Date(inv.lastMarketUpdate).getTime() : 0;
          const lastAttempt = refreshAttempts.current[inv.symbol] || 0;

          // Check staleness (15 mins) AND local cooldown (5 mins) to prevent loops on failure
          // 15 minutes = 900000 ms
          // 5 minutes = 300000 ms
          if (now - lastUpdate > 900000 && now - lastAttempt > 300000) {
            symbolsToRefresh.push({ symbol: inv.symbol, accountId: inv.id });
            refreshAttempts.current[inv.symbol] = now; // Mark attempt
          }
        }
      });

      if (symbolsToRefresh.length > 0) {
        refreshAllPrices.mutate(symbolsToRefresh);
      }
    };

    // Check immediately on mount/update
    checkAndRefreshPrices();

    // Check every minute
    const intervalId = setInterval(checkAndRefreshPrices, 60000);

    return () => clearInterval(intervalId);
  }, [investments, refreshAllPrices]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name || !formData.subType || !formData.units || (!editMode && !formData.amount)) {
      toast.error('Please fill in all fields');
      return;
    }

    try {
      const units = parseFloat(formData.units);
      const amountNum = parseFloat(formData.amount || '0');
      if (!Number.isFinite(units) || units <= 0) {
        toast.error('Enter a valid quantity of units');
        return;
      }
      if (!editMode && (!Number.isFinite(amountNum) || amountNum <= 0)) {
        toast.error('Enter a valid invested amount');
        return;
      }
      const openingBalance = amountNum.toString(); // Send as Rupees, backend converts to paise

      const payload = {
        name: formData.name,
        type: 'ASSET',
        subType: formData.subType,
        symbol: formData.symbol ? formData.symbol.toUpperCase() : null,
        units: units,
        ...(profile?.price != null ? { lastMarketPrice: profile.price } : {}),
        openingBalance: editMode ? undefined : openingBalance, // Only set opening balance on creation
      };

      if (editMode && editingInvestment) {
        await editInvestment.mutateAsync({
          id: editingInvestment.id,
          ...payload,
        });
        toast.success('Investment updated successfully');
      } else {
        await addInvestment.mutateAsync(payload);
        toast.success('Investment added successfully');
      }
      setOpen(false);
      setEditMode(false);
      setEditingInvestment(null);
      setFormData({ name: '', subType: 'stock', amount: '', symbol: '', units: '' });
    } catch (error) {
      toast.error(editMode ? 'Failed to update investment' : 'Failed to add investment');
    }
  };

  const handleEdit = (investment: Account) => {
    setEditingInvestment(investment);
    setEditMode(true);

    const units = investment.units || 0;
    const costRupees =
      units > 0 && investment.averageBuyPrice
        ? ((units * investment.averageBuyPrice) / 100).toFixed(2)
        : (parseFloat(investment.balance) / 100).toFixed(2);

    setFormData({
      name: investment.name,
      subType: investment.subType || 'stock',
      amount: Number(costRupees) > 0 ? costRupees : '',
      symbol: investment.symbol || '',
      units: investment.units?.toString() || '',
    });
    setOpen(true);
  };

  const handleDelete = (investment: Account) => {
    void requestDeleteInvestment(investment);
  };

  const handleLookup = async () => {
    const symbol = formData.symbol.trim().toUpperCase();
    setProfile(null);
    setLookupError(null);
    if (!TICKER_PATTERN.test(symbol)) {
      setLookupError('A ticker uses letters, digits, dots and dashes only - at most 16 characters.');
      return;
    }
    try {
      const found = await lookupSymbol.mutateAsync(symbol);
      setProfile(found);
      setFormData((current) => ({ ...current, symbol: found.symbol, name: current.name || found.name || '' }));
    } catch (error) {
      const message =
        (error as { response?: { data?: { error?: string } } }).response?.data?.error ??
        `Yahoo Finance has no ticker "${symbol}". Check the exchange suffix.`;
      setLookupError(message);
    }
  };

  const chooseTicker = async (match: TickerMatch) => {
    setProfile(null);
    setLookupError(null);
    setFormData((current) => ({ ...current, symbol: match.symbol, name: current.name || match.name || '' }));
    setTickerSearch(match.symbol);
    setSearchTerm(match.symbol);
    setSearchOpen(false);
    try {
      setProfile(await lookupSymbol.mutateAsync(match.symbol));
    } catch {
      setProfile({ ...match, currency: null, price: null });
    }
  };

  const handleTickerSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setSearchOpen(false);
      return;
    }
    if (!tickerMatches.length) return;
    const lastIndex = tickerMatches.length - 1;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSearchOpen(true);
      setSearchActive((index) => (index >= lastIndex ? 0 : index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSearchOpen(true);
      setSearchActive((index) => (index <= 0 ? lastIndex : index - 1));
    } else if (event.key === 'Enter' && searchOpen) {
      event.preventDefault();
      void chooseTicker(tickerMatches[Math.min(searchActive, lastIndex)]);
    }
  };

  const handleDialogClose = (isOpen: boolean) => {
    setOpen(isOpen);
    if (!isOpen) {
      setEditMode(false);
      setEditingInvestment(null);
      setProfile(null);
      setLookupError(null);
      setTickerSearch('');
      setSearchTerm('');
      setSearchOpen(false);
      setFormData({ name: '', subType: 'stock', amount: '', symbol: '', units: '' });
    }
  };



  const formatCurrency = (value: number) => {
    return formatINR(value);
  };

  const getMarketPrice = (symbol: string) => {
    return getPrice(symbol);
  };

  const hasMarketDataError = (symbol: string) => {
    return getError(symbol);
  };

  const getPriceState = (investment: Account) => {
    if (!investment.symbol || !investment.lastMarketPrice) return { stale: false, reason: '' };
    if (hasMarketDataError(investment.symbol)) {
      return { stale: true, reason: 'Live refresh failed; showing the last saved price.' };
    }
    const lastUpdate = investment.lastMarketUpdate ? new Date(investment.lastMarketUpdate).getTime() : 0;
    if (!lastUpdate) return { stale: true, reason: 'No price timestamp; showing the price saved with this holding.' };
    if (Date.now() - lastUpdate > 24 * 60 * 60 * 1000) {
      return { stale: true, reason: `Price from ${new Date(lastUpdate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}, older than a day.` };
    }
    return { stale: false, reason: '' };
  };

  const calculateCurrentValue = (investment: Account) => {
    // Priority: 1. Stored Last Market Price (from DB, updated via API or Manual), 2. Cost Basis (Balance)
    if (investment.lastMarketPrice && investment.units) {
      // lastMarketPrice is Decimal from Prisma, might be string or number in JSON
      return Number(investment.lastMarketPrice) * investment.units * 100; // Convert to cents
    }

    // Fallback to balance (Invested Amount) if no market price is set
    return Number(investment.balance);
  };

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <Card key={i}>
              <CardHeader>
                <Skeleton className="h-6 w-32" />
                <Skeleton className="h-4 w-24" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-8 w-40" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  const totalValue = investments?.reduce((sum, inv) => sum + calculateCurrentValue(inv), 0) || 0;

  const handleManualRefresh = () => {
    if (!investments) return;
    const symbolsToRefresh = investments
      .filter(inv => inv.symbol)
      .map(inv => ({ symbol: inv.symbol!, accountId: inv.id }));

    if (symbolsToRefresh.length > 0) {
      refreshAllPrices.mutate(symbolsToRefresh);
      toast.info('Refreshing market prices...');
    } else {
      toast.info('No symbols to refresh');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow mb-2.5">Portfolio</p>
          <div className="flex items-center gap-2">
            <h1 className="text-display-sm">Investments</h1>
            <PageHelpButton pageKey="investments" label="Investments" className="mt-1" />
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">Holdings priced from market data, valued against book cost.</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleManualRefresh}
            disabled={refreshAllPrices.isPending}
          >
            <TrendingUp className={`mr-2 h-4 w-4 ${refreshAllPrices.isPending ? 'animate-spin' : ''}`} />
            {refreshAllPrices.isPending ? 'Refreshing...' : 'Refresh Prices'}
          </Button>
          <Dialog open={open} onOpenChange={handleDialogClose}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                Add Investment
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{editMode ? 'Edit Investment' : 'Add New Investment'}</DialogTitle>
                <DialogDescription>
                  {editMode ? 'Update the details of your investment' : 'Enter the details of your investment.'}
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit}>
                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label htmlFor="name">Investment Name</Label>
                    <Input
                      id="name"
                      placeholder="e.g., Reliance Industries, HDFC Mutual Fund"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="symbol">
                      Yahoo Finance ticker <span className="font-normal text-muted-foreground">(optional)</span>
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        id="symbol"
                        className="mono uppercase placeholder:normal-case"
                        placeholder="RELIANCE.NS"
                        autoCapitalize="characters"
                        spellCheck={false}
                        value={formData.symbol}
                        aria-invalid={!tickerValid}
                        aria-describedby="symbol-help"
                        onChange={(e) => {
                          setProfile(null);
                          setLookupError(null);
                          setFormData({ ...formData, symbol: e.target.value.toUpperCase().replace(/\s/g, '') });
                        }}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className="shrink-0"
                        disabled={!formData.symbol || !tickerValid || lookupSymbol.isPending}
                        onClick={handleLookup}
                      >
                        {lookupSymbol.isPending ? 'Checking…' : 'Check ticker'}
                      </Button>
                    </div>
                    <p id="symbol-help" className="text-xs leading-relaxed text-muted-foreground">
                      Type it yourself, or search by name below and pick a match. Examples:{' '}
                      {TICKER_EXAMPLES.map((example, index) => (
                        <span key={example}>
                          {index > 0 ? ', ' : ''}
                          <button
                            type="button"
                            className="mono text-primary underline-offset-2 hover:underline"
                            onClick={() => {
                              setProfile(null);
                              setLookupError(null);
                              setFormData((current) => ({ ...current, symbol: example }));
                            }}
                          >
                            {example}
                          </button>
                        </span>
                      ))}
                      . The suffix picks the exchange: .NS NSE, .BO BSE, -USD crypto.
                    </p>
                    {!tickerValid ? (
                      <p className="text-xs text-expense">A ticker uses letters, digits, dots and dashes only - at most 16 characters.</p>
                    ) : null}
                    {lookupError ? <p className="text-xs text-expense">{lookupError}</p> : null}
                    {profile ? (
                      <div className="rounded-control border border-border/70 bg-surface/50 px-3 py-2">
                        <p className="text-[12.5px] font-medium text-foreground">
                          {profile.name ?? profile.symbol}
                        </p>
                        <p className="mono mt-0.5 text-[11px] text-muted-foreground">
                          {profile.symbol}
                          {profile.exchange ? ` · ${profile.exchange}` : ''}
                          {profile.instrumentType ? ` · ${instrumentLabel(profile.instrumentType)}` : ''}
                          {profile.price !== null ? ` · ${profile.currency ?? ''} ${profile.price.toLocaleString('en-IN')}` : ''}
                        </p>
                        {!formData.name && profile.name ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="mt-1 h-7 px-2 text-[11px]"
                            onClick={() => setFormData((current) => ({ ...current, name: profile.name ?? '' }))}
                          >
                            Use “{profile.name}” as the name
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="ticker-search">
                      Find a ticker <span className="font-normal text-muted-foreground">(optional)</span>
                    </Label>
                    <Input
                      id="ticker-search"
                      role="combobox"
                      aria-expanded={searchOpen && tickerMatches.length > 0}
                      aria-controls="ticker-search-results"
                      aria-autocomplete="list"
                      aria-activedescendant={
                        searchOpen && tickerMatches.length ? `ticker-match-${Math.min(searchActive, tickerMatches.length - 1)}` : undefined
                      }
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Type a name: reliance, hdfc bank, bitcoin"
                      value={tickerSearch}
                      onChange={(e) => {
                        setTickerSearch(e.target.value);
                        setSearchOpen(true);
                      }}
                      onFocus={() => setSearchOpen(true)}
                      onKeyDown={handleTickerSearchKeyDown}
                    />
                    {searchOpen && tickerSearch.trim().length >= 2 ? (
                      <div
                        id="ticker-search-results"
                        role="listbox"
                        aria-label="Ticker matches"
                        className="max-h-56 overflow-y-auto rounded-control border border-border/70 bg-popover"
                      >
                        {tickerSearchResults.isFetching && !tickerMatches.length ? (
                          <div className="space-y-1 p-2">
                            <Skeleton className="h-9 w-full" />
                            <Skeleton className="h-9 w-full" />
                          </div>
                        ) : tickerMatches.length ? (
                          tickerMatches.map((match, index) => (
                            <div
                              key={match.symbol}
                              id={`ticker-match-${index}`}
                              role="option"
                              aria-selected={index === searchActive}
                              tabIndex={-1}
                              className={`cursor-pointer px-3 py-2 transition-colors ${
                                index === searchActive ? 'bg-surface' : 'hover:bg-surface/60'
                              } ${formData.symbol === match.symbol ? 'ring-1 ring-inset ring-primary/40' : ''}`}
                              onMouseDown={(event) => event.preventDefault()}
                              onMouseEnter={() => setSearchActive(index)}
                              onClick={() => void chooseTicker(match)}
                            >
                              <p className="truncate text-[13px] font-medium text-foreground">{match.name ?? match.symbol}</p>
                              <p className="mono truncate text-[11px] text-muted-foreground">
                                {match.symbol}
                                {match.exchange ? ` · ${match.exchange}` : ''}
                                {match.instrumentType ? ` · ${instrumentLabel(match.instrumentType)}` : ''}
                              </p>
                            </div>
                          ))
                        ) : tickerSearchResults.isError ? (
                          <p className="px-3 py-2 text-[12px] text-muted-foreground">
                            Yahoo Finance search is unreachable - type the ticker below instead.
                          </p>
                        ) : (
                          <p className="px-3 py-2 text-[12px] text-muted-foreground">
                            Nothing matches “{tickerSearch.trim()}”. Try the full company name, or type the ticker below.
                          </p>
                        )}
                      </div>
                    ) : null}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="type">Type</Label>
                    <Select value={formData.subType} onValueChange={(value) => setFormData({ ...formData, subType: value })}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="stock">Stock</SelectItem>
                        <SelectItem value="mutual-fund">Mutual Fund</SelectItem>
                        <SelectItem value="etf">ETF</SelectItem>
                        <SelectItem value="crypto">Cryptocurrency</SelectItem>
                        <SelectItem value="bond">Bond</SelectItem>
                        <SelectItem value="other-investment">Other Investment</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="amount">{editMode ? 'Invested Amount / Cost Basis (₹)' : 'Invested Amount (₹)'}</Label>
                      <Input
                        id="amount"
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={formData.amount}
                        readOnly={editMode}
                        disabled={editMode}
                        onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="units">Quantity (Units)</Label>
                      <Input
                        id="units"
                        type="number"
                        step="0.0001"
                        placeholder="10"
                        value={formData.units}
                        onChange={(e) => setFormData({ ...formData, units: e.target.value })}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="computedPurchasePrice">
                      {editMode ? 'Avg Purchase Price / Unit (₹, computed)' : 'Purchase Price / Unit (₹, computed)'}
                    </Label>
                    <Input
                      id="computedPurchasePrice"
                      type="text"
                      readOnly
                      disabled
                      placeholder="Auto (Amount / Quantity)"
                      value={(() => {
                        const u = parseFloat(formData.units || '0');
                        const amt = parseFloat(formData.amount || '0');
                        return u > 0 && amt > 0 ? `₹${(amt / u).toFixed(2)}` : '';
                      })()}
                      className="bg-muted/60 text-muted-foreground"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Computed as Invested Amount ÷ Quantity. Additional purchases update this weighted average automatically.
                    </p>
                  </div>
                </div>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={() => handleDialogClose(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={addInvestment.isPending || editInvestment.isPending}>
                    {addInvestment.isPending || editInvestment.isPending
                      ? editMode
                        ? 'Updating...'
                        : 'Adding...'
                      : editMode
                        ? 'Update Investment'
                        : 'Add Investment'}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <Card className="glass-card border-0">
        <CardHeader>
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Total Portfolio Value
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="tabular break-words text-2xl font-bold sm:text-3xl lg:text-4xl">
            {portfolio.data
              ? formatCurrency(Number(portfolio.data.totals.marketValue) * 100)
              : formatCurrency(totalValue)}
          </div>          <p className="text-sm text-muted-foreground mt-2">
            {portfolio.data
              ? `${portfolio.data.totals.count} holdings across every type`
              : `${investments?.length || 0} investments`}
          </p>
        </CardContent>
      </Card>

      {investments && investments.length > 0 ? (
        <div className="space-y-4">
          <PortfolioPanel />
          {!selectedType ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {['stock', 'mutual-fund', 'crypto', 'bond', 'etf', 'other-investment'].map(type => {
                const typeInvestments = investments.filter(inv => (inv.subType || 'other-investment') === type);
                if (typeInvestments.length === 0) return null;

                // Same source as the analytics above, so the two never disagree.
                const classValue = portfolio.data?.classes.find((group) => group.key === type)?.value;
                const typeTotal = classValue
                  ? Number(classValue) * 100
                  : typeInvestments.reduce((sum, inv) => sum + calculateCurrentValue(inv), 0);

                return (
                  <Card
                    key={type}
                    className="cursor-pointer transition-all duration-300 hover:shadow-xl hover:scale-[1.02] glass-card border-0 group"
                    onClick={() => setSelectedType(type)}
                  >
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                      <CardTitle className="text-lg font-medium capitalize">
                        {type.replace('-', ' ')}
                      </CardTitle>
                      {type === 'crypto' ? (
                        <DollarSign className="h-5 w-5 text-muted-foreground group-hover:text-primary transition-colors" />
                      ) : type === 'stock' ? (
                        <TrendingUp className="h-5 w-5 text-muted-foreground group-hover:text-primary transition-colors" />
                      ) : (
                        <PieChart className="h-5 w-5 text-muted-foreground group-hover:text-primary transition-colors" />
                      )}
                    </CardHeader>
                    <CardContent>
                      <div className="text-2xl font-bold text-primary">
                        {formatCurrency(typeTotal)}
                      </div>
                      <div className="flex items-center justify-between mt-2">
                        <p className="text-xs text-muted-foreground">
                          {typeInvestments.length} {typeInvestments.length === 1 ? 'Investment' : 'Investments'}
                        </p>
                        <ChevronRight className="h-4 w-4 text-muted-foreground/50 group-hover:text-primary transition-colors" />
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : (
            <div className="space-y-4">
              <Button variant="ghost" className="pl-0 hover:bg-transparent hover:text-primary" onClick={() => setSelectedType(null)}>
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back to Categories
              </Button>
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-2xl font-bold capitalize">{selectedType.replace('-', ' ')}</h2>
                <span className="text-muted-foreground bg-secondary/50 px-3 py-1 rounded-full text-sm">
                  {investments.filter(inv => (inv.subType || 'other-investment') === selectedType).length} Investments
                </span>
              </div>
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {investments.filter(inv => (inv.subType || 'other-investment') === selectedType).map((investment) => {
                  const marketPrice = investment.symbol ? getMarketPrice(investment.symbol) : null;
                  const marketError = investment.symbol ? hasMarketDataError(investment.symbol) : null;
                  const priceState = getPriceState(investment);
                  const invested = Number(investment.balance); // Assuming balance is cost basis
                  const current = calculateCurrentValue(investment);
                  const change = current - invested;
                  const changePercent = invested > 0 ? (change / invested) * 100 : 0;

                  return (
                    <Card
                      key={investment.id}
                      className="transition-all duration-300 hover:shadow-xl hover:scale-[1.02] glass-card border-0 cursor-pointer"
                      onClick={() => setLedgerDialog({ open: true, accountId: investment.id, accountName: investment.name })}
                    >
                      <CardHeader className="pb-2">
                        <CardTitle className="flex items-center justify-between text-base">
                          <span className="truncate" title={investment.name}>{investment.name}</span>
                          <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            {change >= 0 ? (
                              <TrendingUp className="h-4 w-4 shrink-0 text-success" />
                            ) : (
                              <TrendingDown className="h-4 w-4 text-destructive flex-shrink-0" />
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 flex-shrink-0 hover:bg-primary/10 hover:text-primary-strong"
                              onClick={() => handleEdit(investment)}
                            >
                              <Edit className="h-3 w-3" />
                            </Button>
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive flex-shrink-0 hover:bg-destructive/10">
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>Delete Investment?</AlertDialogTitle>
                                  <AlertDialogDescription>
                                    This will permanently delete this investment. This action cannot be undone.
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                                  <AlertDialogAction onClick={() => handleDelete(investment)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                    Delete
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </div>
                        </CardTitle>
                        <CardDescription className="text-xs font-mono">{investment.symbol}</CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-2 text-sm">
                        {marketError && (
                          <div className="py-1 px-2 h-auto bg-destructive/10 text-destructive rounded mb-2">
                            <p className="text-[10px]">
                              {marketError}
                            </p>
                          </div>
                        )}
                        <div className="flex justify-between items-end">
                          <div>
                            <p className="text-xs text-muted-foreground">Current Value</p>
                            <p className="text-lg font-bold">{formatCurrency(current)}</p>
                          </div>
                          <div className="text-right">
                            <p className={`tabular font-medium ${change >= 0 ? 'text-success' : 'text-destructive'}`}>
                              {change >= 0 ? '+' : ''}{changePercent.toFixed(1)}%
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 border-t border-border pt-2">
                          <div>
                            <p className="text-[10px] text-muted-foreground">Invested</p>
                            <p className="font-medium">{formatCurrency(invested)}</p>
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] text-muted-foreground">Gain/Loss</p>
                            <p className={`tabular font-medium ${change >= 0 ? 'text-success' : 'text-destructive'}`}>
                              {formatCurrency(change)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-muted-foreground">Units</p>
                            <p className="font-medium">{investment.units?.toFixed(4)}</p>
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] text-muted-foreground">
                              {marketPrice ? 'Live Price' : investment.lastMarketPrice ? 'Last saved price' : 'Live Price'}
                            </p>
                            <p className="font-medium text-primary">
                              {marketPrice ? formatCurrency(marketPrice * 100) : (investment.lastMarketPrice ? formatCurrency(Number(investment.lastMarketPrice) * 100) : '-')}
                            </p>
                            {priceState.stale && (
                              <span
                                title={priceState.reason}
                                aria-label={`Price is stale. ${priceState.reason}`}
                                className="mt-1 inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-1.5 py-0.5 text-[10px] font-medium text-warning"
                              >
                                Stale
                              </span>
                            )}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <Card className="glass-card border-0">
          <CardContent className="flex flex-col items-center justify-center py-12">
            <TrendingUp className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="text-lg font-medium mb-2">No investments yet</p>
            <p className="text-sm text-muted-foreground mb-4">Start tracking your portfolio by adding your first investment</p>
            <Button onClick={() => setOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Add Investment
            </Button>
          </CardContent>
        </Card>
      )}

      <LedgerViewDialog
        open={ledgerDialog.open}
        onOpenChange={(open) => setLedgerDialog(prev => ({ ...prev, open }))}
        accountId={ledgerDialog.accountId}
        accountName={ledgerDialog.accountName}
        onAccountChange={(id: number, name: string) => setLedgerDialog({ open: true, accountId: id, accountName: name })}
      />
      {deleteDialog}
    </div>
  );
}
