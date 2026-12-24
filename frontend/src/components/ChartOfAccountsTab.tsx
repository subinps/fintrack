import { useState, useMemo, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useGetAccounts, useAddAccount, useEditAccount } from '../hooks/useQueries';
import { useAccountDeletion } from './AccountDeleteDialog';
import { Plus, Edit, Trash2, TrendingUp, TrendingDown, Check, ChevronsUpDown, Download, FileSpreadsheet, Search, FileText, Landmark, CreditCard, Scale, Upload, Lock } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import type { Account } from '../hooks/useQueries';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useGetCategories, useAddCategory, useEditCategory, useDeleteCategory } from '../hooks/useQueries';
import { ScrollArea } from './ui/scroll-area';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { LedgerViewDialog } from './LedgerViewDialog';
import { IconBadge, type BadgeTone } from '@/components/system/IconBadge';
import { PageHelpButton } from '@/components/system/PageGuide';
import { formatINR } from '@/lib/finance';
import { extractServerError } from '@/lib/server-error';
import { toCsvLine } from '@/lib/safe-csv';
import { accountCategoryKind } from '@/lib/categories';
import {
    CategoryAccountFields,
    EMPTY_CATEGORY_TERMS,
    termsFromAccount,
    termsToAccountPayload,
    type CategoryAccountTerms,
} from './CategoryAccountFields';
import type { LucideIcon } from 'lucide-react';
import api from '../lib/api';
import { useImportAccounts } from '../hooks/useFinance';
import { categoryKey, categoryLabel, defaultCategoryNames, featureFor } from '@/lib/categories';

function CategoryManager() {
    const { data: categories, isLoading } = useGetCategories();
    const { data: accounts } = useGetAccounts();
    const addCategory = useAddCategory();
    const editCategory = useEditCategory();
    const deleteCategory = useDeleteCategory();
    const [newCategory, setNewCategory] = useState('');
    const [selectedType, setSelectedType] = useState('ASSET');
    const [search, setSearch] = useState('');
    const [editingId, setEditingId] = useState<number | null>(null);
    const [editingName, setEditingName] = useState('');

    const handleAdd = async () => {
        if (!newCategory.trim()) return;
        try {
            await addCategory.mutateAsync({ name: newCategory.trim(), type: selectedType });
            setNewCategory('');
            toast.success('Category added');
        } catch (error: any) {
            toast.error(error?.response?.data?.error || 'Failed to add category');
        }
    };

    const handleDelete = async (id: number) => {
        try {
            await deleteCategory.mutateAsync(id);
            toast.success('Category deleted');
        } catch (error: any) {
            toast.error(error?.response?.data?.error || 'Failed to delete category');
        }
    };

    const startEdit = (id: number, name: string) => {
        setEditingId(id);
        setEditingName(name);
    };

    const saveEdit = async () => {
        if (editingId === null || !editingName.trim()) return;
        try {
            await editCategory.mutateAsync({ id: editingId, name: editingName.trim() });
            toast.success('Category updated');
            setEditingId(null);
        } catch (error: any) {
            toast.error(error?.response?.data?.error || 'Failed to update category');
        }
    };

    // Accounts store the canonical key, categories may carry an older label; count by key.
    const usage = useMemo(() => {
        const counts = new Map<string, number>();
        for (const account of accounts || []) {
            if (!account.subType) continue;
            const key = `${account.type}:${categoryKey(account.subType)}`;
            counts.set(key, (counts.get(key) || 0) + 1);
        }
        return counts;
    }, [accounts]);

    const filteredCategories = (categories || []).filter((c) => {
        if (c.type !== selectedType) return false;
        const term = search.trim().toLowerCase();
        if (!term) return true;
        return categoryLabel(c.key ?? c.name).toLowerCase().includes(term) || c.name.toLowerCase().includes(term);
    });

    return (
        <div className="flex h-full flex-col gap-4">
            <div className="flex flex-wrap gap-2">
                {['ASSET', 'LIABILITY', 'INCOME', 'EXPENSE', 'EQUITY'].map(type => (
                    <Button
                        key={type}
                        variant={selectedType === type ? 'default' : 'outline'}
                        size="sm"
                        className="shrink-0"
                        onClick={() => { setSelectedType(type); setEditingId(null); }}
                    >
                        {type.charAt(0) + type.slice(1).toLowerCase()}
                    </Button>
                ))}
            </div>
            <div className="flex gap-2">
                <Input
                    placeholder={`New ${selectedType.toLowerCase()} category...`}
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
                />
                <Button onClick={handleAdd} disabled={addCategory.isPending} className="shrink-0">Add</Button>
            </div>
            <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter categories" className="pl-9" />
            </div>
            <div className="flex-1 overflow-hidden rounded-md border">
                <ScrollArea className="h-[300px]">
                    {isLoading ? (
                        <div className="space-y-2 p-3">
                            {[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-9 w-full" />)}
                        </div>
                    ) : filteredCategories.length === 0 ? (
                        <p className="p-6 text-center text-sm text-muted-foreground">
                            {search.trim() ? `No ${selectedType.toLowerCase()} categories match "${search.trim()}".` : `No ${selectedType.toLowerCase()} categories yet - add one above.`}
                        </p>
                    ) : (
                        <ul className="divide-y">
                            {filteredCategories.map(cat => {
                                const key = cat.key ?? categoryKey(cat.name);
                                const label = categoryLabel(key || cat.name);
                                const feature = featureFor(cat.type, key);
                                const locked = Boolean(cat.isSystem) || Boolean(feature);
                                const used = usage.get(`${cat.type}:${key}`) || 0;
                                const isEditing = editingId === cat.id && !locked;
                                return (
                                    <li key={cat.id} className="flex min-h-11 items-center gap-2 px-3 py-1.5">
                                        {isEditing ? (
                                            <>
                                                <Input
                                                    autoFocus
                                                    value={editingName}
                                                    onChange={(e) => setEditingName(e.target.value)}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Enter') saveEdit();
                                                        if (e.key === 'Escape') setEditingId(null);
                                                    }}
                                                    className="h-9 min-w-0"
                                                    aria-label={`Rename ${cat.name}`}
                                                />
                                                <Button size="sm" className="shrink-0" onClick={saveEdit} disabled={editCategory.isPending} aria-label={`Save ${cat.name}`}>
                                                    <Check className="h-4 w-4" />
                                                </Button>
                                                <Button size="sm" variant="ghost" className="shrink-0" onClick={() => setEditingId(null)}>Cancel</Button>
                                            </>
                                        ) : (
                                            <>
                                                <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
                                                <span className="shrink-0 whitespace-nowrap text-[11px] text-muted-foreground">
                                                    {used > 0 ? `${used} account${used === 1 ? '' : 's'}` : 'unused'}
                                                </span>
                                                {locked ? (
                                                    <span
                                                        className="flex shrink-0 items-center gap-1 rounded-full bg-surface-strong px-2 py-0.5 text-[11px] text-muted-foreground"
                                                        title={
                                                            feature
                                                                ? `Fixed: ${feature} reads this category, so renaming or deleting it would break that screen.`
                                                                : 'Fixed: a feature reads this category.'
                                                        }
                                                    >
                                                        <Lock className="h-3 w-3" aria-hidden="true" />
                                                        {feature ?? 'Fixed'}
                                                        <span className="sr-only">
                                                            {`Locked. ${feature ?? 'A feature'} reads this category, so it cannot be renamed or deleted.`}
                                                        </span>
                                                    </span>
                                                ) : (
                                                <Button
                                                    variant="ghost"
                                                    size="icon"
                                                    className="h-9 w-9 shrink-0"
                                                    aria-label={`Edit ${label}`}
                                                    onClick={() => startEdit(cat.id, cat.name)}
                                                >
                                                    <Edit className="h-4 w-4" />
                                                </Button>
                                                )}
                                                {!locked && (
                                                <AlertDialog>
                                                    <AlertDialogTrigger asChild>
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="h-9 w-9 shrink-0 text-destructive"
                                                            aria-label={`Delete ${label}`}
                                                        >
                                                            <Trash2 className="h-4 w-4" />
                                                        </Button>
                                                    </AlertDialogTrigger>
                                                    <AlertDialogContent>
                                                        <AlertDialogHeader>
                                                            <AlertDialogTitle>Delete "{label}"?</AlertDialogTitle>
                                                            <AlertDialogDescription>
                                                                It disappears from pickers, filters and reports.
                                                                {used > 0
                                                                    ? ` ${used} account${used === 1 ? '' : 's'} still use it and keep the label.`
                                                                    : ' No account is using it.'}
                                                            </AlertDialogDescription>
                                                        </AlertDialogHeader>
                                                        <AlertDialogFooter>
                                                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                            <AlertDialogAction
                                                                onClick={() => handleDelete(cat.id)}
                                                                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                                            >
                                                                Delete
                                                            </AlertDialogAction>
                                                        </AlertDialogFooter>
                                                    </AlertDialogContent>
                                                </AlertDialog>
                                                )}
                                            </>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </ScrollArea>
            </div>
            <p className="text-[11px] text-muted-foreground">
                Renaming a category renames the accounts that use it, so pickers and reports stay in step. Delete only removes the label; accounts keep theirs.
            </p>
        </div>
    );
}

/** One icon and colour per account type, shared by the type switcher and the rows. */
const TYPE_META: Record<string, { tone: BadgeTone; icon: LucideIcon; label: string; blurb: string }> = {
    ASSET: { tone: 'assets', icon: Landmark, label: 'Assets', blurb: 'What you own' },
    LIABILITY: { tone: 'liabilities', icon: CreditCard, label: 'Liabilities', blurb: 'What you owe' },
    EQUITY: { tone: 'equity', icon: Scale, label: 'Equity', blurb: 'What is left over' },
    INCOME: { tone: 'income', icon: TrendingUp, label: 'Income', blurb: 'What comes in' },
    EXPENSE: { tone: 'expense', icon: TrendingDown, label: 'Expenses', blurb: 'What goes out' },
};

export function ChartOfAccountsTab() {
    const { data: accounts, isLoading } = useGetAccounts();
    const addAccount = useAddAccount();
    const editAccount = useEditAccount();
    const { requestDelete, dialog: accountDeleteDialog } = useAccountDeletion();

    const [open, setOpen] = useState(false);
    const [editMode, setEditMode] = useState(false);
    const [editingAccount, setEditingAccount] = useState<Account | null>(null);
    const [formData, setFormData] = useState({
        name: '',
        type: 'ASSET',
        subType: '',
        openingBalance: '',
    });
    const [categoryTerms, setCategoryTerms] = useState<CategoryAccountTerms>(EMPTY_CATEGORY_TERMS);
    const [formError, setFormError] = useState<string | null>(null);
    const [subTypeOpen, setSubTypeOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    // Ledger Dialog State
    const [ledgerDialog, setLedgerDialog] = useState<{ open: boolean; accountId: number | null; accountName: string }>({
        open: false,
        accountId: null,
        accountName: '',
    });

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setFormError(null);
        if (!formData.name.trim() || !formData.type) {
            const msg = 'Please fill in required fields';
            setFormError(msg);
            toast.error(msg);
            return;
        }

        const categoryKind = accountCategoryKind(formData.type, formData.subType);
        const categoryPayload = termsToAccountPayload(categoryKind, categoryTerms, {
            editMode,
            openingBalance: formData.openingBalance,
        });

        try {
            if (editMode && editingAccount) {
                await editAccount.mutateAsync({
                    id: editingAccount.id,
                    name: formData.name,
                    type: formData.type,
                    subType: formData.subType,
                    ...categoryPayload,
                });
                toast.success('Account updated successfully');
            } else {
                await addAccount.mutateAsync({
                    name: formData.name,
                    type: formData.type,
                    subType: formData.subType,
                    openingBalance: formData.openingBalance,
                    ...categoryPayload,
                });
                toast.success('Account created successfully');
            }
            setOpen(false);
            resetForm();
        } catch (error) {
            const msg = extractServerError(error, editMode ? 'Failed to update account' : 'Failed to create account').message;
            setFormError(msg);
            toast.error(msg);
        }
    };

    const resetForm = () => {
        setEditMode(false);
        setEditingAccount(null);
        setFormData({ name: '', type: 'ASSET', subType: '', openingBalance: '' });
        setCategoryTerms(EMPTY_CATEGORY_TERMS);
        setFormError(null);
    };

    const handleEdit = (account: Account) => {
        setEditingAccount(account);
        setEditMode(true);
        setFormData({
            name: account.name,
            type: account.type,
            subType: account.subType || '',
            openingBalance: '', // Cannot easily edit opening balance
        });
        setCategoryTerms(termsFromAccount(account));
        setOpen(true);
    };

    const handleDelete = async (account: Account) => {
        await requestDelete(account);
    };

    const handleExportLedger = async (accountId: number, accountName: string) => {
        try {
            const response = await api.get(`/accounts/${accountId}/export`, {
                responseType: 'blob',
            });

            const url = window.URL.createObjectURL(new Blob([response.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `ledger_${accountName.replace(/[^a-z0-9]/gi, '_')}.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
            toast.success('Ledger exported successfully');
        } catch (error) {
            console.error('Export failed:', error);
            toast.error('Failed to export ledger');
        }
    };

    const importAccounts = useImportAccounts();
    const [importingAccounts, setImportingAccounts] = useState(false);
    const importRef = useRef<HTMLInputElement>(null);

    const handleImportAccounts = async (file: File) => {
        setImportingAccounts(true);
        try {
            const result = await importAccounts.mutateAsync({ file });
            const parts = [`${result.created} account${result.created === 1 ? '' : 's'} imported`];
            if (result.skipped.length) parts.push(`${result.skipped.length} already existed`);
            if (result.errors.length) parts.push(`${result.errors.length} row${result.errors.length === 1 ? '' : 's'} skipped`);
            if (result.created === 0) toast.warning(parts.join(' · '));
            else toast.success(parts.join(' · '));
            if (result.errors.length) {
                toast.warning(result.errors.slice(0, 3).map((row) => `Row ${row.row}: ${row.message}`).join(' '), { duration: 12000 });
            }
        } catch (error) {
            const message = (error as { response?: { data?: { error?: string } } }).response?.data?.error;
            toast.error(message ?? 'Could not import that file.');
        } finally {
            setImportingAccounts(false);
            if (importRef.current) importRef.current.value = '';
        }
    };

    const downloadTemplate = async () => {
        try {
            const response = await api.get('/import/template.xlsx', { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
            const a = document.createElement('a');
            a.href = url;
            a.download = 'fynd-money-account-template.xlsx';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.URL.revokeObjectURL(url);
            toast.success('Template downloaded - fill it in and import it back.');
        } catch {
            toast.error('Could not build the template.');
        }
    };

    const handleExport = () => {
        if (!accounts) return;
        const headers = ['ID', 'Name', 'Type', 'Sub Type', 'Balance'];
        const csvContent = [
            headers.join(','),
            ...accounts.map(acc => toCsvLine([
                acc.id,
                acc.name,
                acc.type,
                acc.subType || '',
                Number((Number(acc.balance) / 100).toFixed(2))
            ]))
        ].join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `chart_of_accounts_${new Date().toISOString().split('T')[0]}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
    };

    const formatCurrency = (value: number) => {
        return formatINR(value);
    };

    const accountTypes = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'];

    const { data: dynamicCategories } = useGetCategories();

    // Get unique subTypes for the current selected type in the form
    const existingSubTypes = useMemo(() => Array.from(new Set([
        ...defaultCategoryNames(formData.type),
        ...(accounts
            ?.filter(a => a.type === formData.type)
            .map(a => categoryLabel(a.subType))
            .filter(Boolean) as string[] || []),
        ...(dynamicCategories
            ?.filter(c => c.type === formData.type)
            .map(c => c.name) || [])
    ])).sort(), [formData.type, accounts, dynamicCategories]);

    const [searchValue, setSearchValue] = useState("");

    // Grouping Logic
    const getGroupedAccounts = (type: string) => {
        const term = searchQuery.trim().toLowerCase();
        const filtered = accounts?.filter(a =>
            a.type === type &&
            (!term ||
                a.name.toLowerCase().includes(term) ||
                (a.subType || '').toLowerCase().includes(term) ||
                categoryLabel(a.subType).toLowerCase().includes(term))
        ) || [];

        // Accounts hold the canonical key; the group heading shows its human label.
        const grouped: Record<string, { label: string; accounts: Account[], total: number }> = {};

        filtered.forEach(acc => {
            const key = acc.subType ? categoryKey(acc.subType) : 'uncategorised';
            if (!grouped[key]) {
                grouped[key] = { label: acc.subType ? categoryLabel(key) : 'Uncategorised', accounts: [], total: 0 };
            }
            grouped[key].accounts.push(acc);
            grouped[key].total += Number(acc.balance);
        });

        return Object.entries(grouped).sort((a, b) => a[1].label.localeCompare(b[1].label));
    };

    /** Counts and balances per account type, shown on the type switcher. */
    const typeStats = accountTypes.map(type => {
        const ofType = accounts?.filter(a => a.type === type) || [];
        const matching = getGroupedAccounts(type).reduce((n, [, group]) => n + group.accounts.length, 0);
        return {
            type,
            count: ofType.length,
            matching,
            total: ofType.reduce((sum, account) => sum + Number(account.balance), 0),
        };
    });

    if (isLoading) {
        return <Skeleton className="h-64 w-full" />;
    }

    return (
        <div className="space-y-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                    <p className="eyebrow mb-2.5">Structure</p>
                    <h1 className="text-display-sm">Chart of accounts</h1>
                    <PageHelpButton pageKey="chart-of-accounts" label="Chart of accounts" className="mt-1" />
                    <p className="mt-1.5 text-sm text-muted-foreground">Every account, category and ledger in one tree.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={handleExport}>
                        <Download className="h-4 w-4" />
                        Export CSV
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void downloadTemplate()}
                        title="Download the .xlsx template with Group and Type dropdowns already filled in"
                    >
                        <Download className="h-4 w-4" />
                        Template
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => importRef.current?.click()}
                        disabled={importingAccounts}
                        title="Import a .xlsx or .csv with Name, Type, Sub type and Opening balance columns"
                    >
                        <Upload className="h-4 w-4" />
                        {importingAccounts ? 'Importing…' : 'Import accounts'}
                    </Button>
                    <input
                        ref={importRef}
                        type="file"
                        accept=".csv,.xlsx"
                        className="sr-only"
                        aria-label="Import accounts from a spreadsheet"
                        tabIndex={-1}
                        onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void handleImportAccounts(file);
                        }}
                    />
                    <Dialog>
                        <DialogTrigger asChild>
                            <Button variant="outline" size="sm">
                                <Plus className="h-4 w-4" />
                                Manage categories
                            </Button>
                        </DialogTrigger>
                        <DialogContent className="max-w-2xl max-h-[80vh] overflow-hidden flex flex-col">
                            <DialogHeader>
                                <DialogTitle>Manage Categories</DialogTitle>
                                <DialogDescription>
                                    Every category your accounts, budgets and transactions can use. Renaming one renames the accounts that use it. Rows marked
                                    with a lock are read by a feature, so they stay fixed.
                                </DialogDescription>
                            </DialogHeader>
                            <CategoryManager />
                        </DialogContent>
                    </Dialog>
                    <Dialog open={open} onOpenChange={(val) => { setOpen(val); if (!val) resetForm(); }}>
                        <DialogTrigger asChild>
                            <Button>
                                <Plus className="mr-2 h-4 w-4" />
                                Add Account
                            </Button>
                        </DialogTrigger>
                        <DialogContent className="max-h-[85vh] overflow-y-auto">
                            <DialogHeader>
                                <DialogTitle>{editMode ? 'Edit Account' : 'Create New Account'}</DialogTitle>
                                <DialogDescription>
                                    Add an account or category to track your money.
                                </DialogDescription>
                            </DialogHeader>
                            <form onSubmit={handleSubmit}>
                                <div className="space-y-4 py-4">
                                    <div className="space-y-2">
                                        <Label htmlFor="name">Account Name</Label>
                                        <Input
                                            id="name"
                                            placeholder="e.g., Groceries, Salary, HDFC Bank"
                                            value={formData.name}
                                            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="type">Account Type</Label>
                                        <Select
                                            value={formData.type}
                                            onValueChange={(value) => {
                                                setFormData({ ...formData, type: value, subType: '' });
                                                setCategoryTerms(EMPTY_CATEGORY_TERMS);
                                            }}
                                        >
                                            <SelectTrigger>
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {accountTypes.map(type => (
                                                    <SelectItem key={type} value={type}>{type}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="space-y-2 flex flex-col">
                                        <Label htmlFor="subType">Group / Category</Label>
                                        <Popover open={subTypeOpen} onOpenChange={setSubTypeOpen}>
                                            <PopoverTrigger asChild>
                                                <Button
                                                    variant="outline"
                                                    role="combobox"
                                                    aria-expanded={subTypeOpen}
                                                    className="w-full justify-between"
                                                >
                                                    {formData.subType || "Select or create sub-type..."}
                                                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                                </Button>
                                            </PopoverTrigger>
                                            <PopoverContent className="w-[min(400px,calc(100vw-2rem))] p-0" align="start">
                                                <Command>
                                                    <CommandInput
                                                        placeholder="Search sub-type..."
                                                        value={searchValue}
                                                        onValueChange={setSearchValue}
                                                    />
                                                    <CommandList className="max-h-[300px] overflow-y-auto">
                                                        <CommandEmpty>
                                                            <div className="p-2">
                                                                <p className="text-sm text-muted-foreground mb-2">No sub-type found.</p>
                                                                <Button
                                                                    variant="outline"
                                                                    size="sm"
                                                                    className="w-full"
                                                                    onClick={() => {
                                                                        setFormData({ ...formData, subType: searchValue });
                                                                        setSubTypeOpen(false);
                                                                    }}
                                                                >
                                                                    Create "{searchValue}"
                                                                </Button>
                                                            </div>
                                                        </CommandEmpty>
                                                        <CommandGroup heading="Existing Sub-Types">
                                                            {existingSubTypes.map((subType) => (
                                                                <CommandItem
                                                                    key={subType}
                                                                    value={subType}
                                                                    onSelect={(currentValue) => {
                                                                        setFormData({ ...formData, subType: currentValue });
                                                                        setSubTypeOpen(false);
                                                                    }}
                                                                    className="cursor-pointer"
                                                                >
                                                                    <Check
                                                                        className={cn(
                                                                            "mr-2 h-4 w-4",
                                                                            formData.subType === subType ? "opacity-100" : "opacity-0"
                                                                        )}
                                                                    />
                                                                    {subType}
                                                                </CommandItem>
                                                            ))}
                                                        </CommandGroup>
                                                    </CommandList>
                                                </Command>
                                            </PopoverContent>
                                        </Popover>
                                        <p className="text-xs text-muted-foreground">Select from existing or type a new one to create a ledger group.</p>
                                    </div>
                                    <CategoryAccountFields
                                        type={formData.type}
                                        subType={formData.subType}
                                        terms={categoryTerms}
                                        onChange={setCategoryTerms}
                                        openingBalance={formData.openingBalance}
                                        onOpeningBalanceChange={(next) => setFormData((prev) => ({ ...prev, openingBalance: next }))}
                                        editMode={editMode}
                                        idPrefix="coa"
                                    />
                                    {!editMode && accountCategoryKind(formData.type, formData.subType) !== 'investment' && (
                                        <div className="space-y-2">
                                            <Label htmlFor="openingBalance">Opening Balance (₹)</Label>
                                            <Input
                                                id="openingBalance"
                                                type="number"
                                                step="0.01"
                                                placeholder="0.00"
                                                value={formData.openingBalance}
                                                onChange={(e) => setFormData({ ...formData, openingBalance: e.target.value })}
                                            />
                                            <p className="text-xs text-muted-foreground">Initial balance (creates an Equity transaction)</p>
                                        </div>
                                    )}
                                    {formError && (
                                        <p role="alert" className="rounded-control border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                                            {formError}
                                        </p>
                                    )}
                                </div>
                                <DialogFooter>
                                    <Button type="button" variant="outline" onClick={() => { setOpen(false); resetForm(); }}>
                                        Cancel
                                    </Button>
                                    <Button type="submit" disabled={addAccount.isPending || editAccount.isPending}>
                                        {editMode ? 'Update Account' : 'Create Account'}
                                    </Button>
                                </DialogFooter>
                            </form>
                        </DialogContent>
                    </Dialog>
                </div>
            </div>

            <div className="relative">
                <Search className="absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                    type="search"
                    placeholder="Search accounts by name or category…"
                    className="pl-9"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                />
            </div>

            <Tabs defaultValue="ASSET" className="space-y-4">
                <TabsList className="flex h-auto w-full snap-x gap-2 overflow-x-auto bg-transparent p-0 [-ms-overflow-style:none] [scrollbar-width:none] sm:grid sm:grid-cols-3 sm:overflow-visible lg:grid-cols-5">
                    {typeStats.map(({ type, count, matching, total }) => {
                        const meta = TYPE_META[type];
                        return (
                            <TabsTrigger
                                key={type}
                                value={type}
                                className="group h-auto min-w-[9.5rem] snap-start justify-start gap-3 rounded-2xl border border-border bg-card px-3 py-3 text-left transition-colors duration-feedback ease-vault hover:border-primary/30 data-[state=active]:border-primary/45 data-[state=active]:bg-primary/5 data-[state=active]:shadow-sm sm:min-w-0"
                            >
                                <IconBadge icon={meta.icon} tone={meta.tone} size="sm" />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm font-medium text-foreground">{meta.label}</span>
                                    <span className="block truncate text-caption tabular-nums text-muted-foreground">
                                        {searchQuery ? `${matching} of ${count}` : count} · <span className="font-medium text-foreground">{formatINR(total, { compact: true })}</span>
                                    </span>
                                </span>
                            </TabsTrigger>
                        );
                    })}
                </TabsList>

                {accountTypes.map(type => {
                    const groupedAccounts = getGroupedAccounts(type);

                    return (
                        <TabsContent key={type} value={type} className="space-y-4">
                            {groupedAccounts.length === 0 ? (
                                <div className="panel flex flex-col items-center gap-4 px-6 py-12 text-center">
                                    <IconBadge icon={TYPE_META[type].icon} tone={TYPE_META[type].tone} size="lg" />
                                    <div className="space-y-1">
                                        <p className="text-body font-medium text-foreground">
                                            {searchQuery
                                                ? `No ${TYPE_META[type].label.toLowerCase()} match “${searchQuery}”`
                                                : `No ${TYPE_META[type].label.toLowerCase()} yet`}
                                        </p>
                                        <p className="mx-auto max-w-sm text-small text-muted-foreground">
                                            {searchQuery
                                                ? 'Try a shorter word, or clear the search to see every account.'
                                                : `Add one with Add account above to start recording ${TYPE_META[type].label.toLowerCase()} in your ledger.`}
                                        </p>
                                    </div>
                                    {searchQuery && (
                                        <Button variant="outline" size="sm" onClick={() => setSearchQuery('')}>
                                            Clear search
                                        </Button>
                                    )}
                                </div>
                            ) : (
                                <Accordion type="multiple" defaultValue={groupedAccounts.map(([groupKey]) => groupKey)} className="w-full space-y-3">
                                    {groupedAccounts.map(([groupKey, { label: groupLabel, accounts: groupAccounts, total }]) => (
                                        <AccordionItem key={groupKey} value={groupKey} className="panel overflow-hidden px-1">
                                            <AccordionTrigger className="px-4 py-4 hover:no-underline">
                                                <div className="flex w-full items-center justify-between gap-3 pr-2">
                                                    <div className="flex min-w-0 items-center gap-2">
                                                        <span className="truncate text-body font-semibold text-foreground">{groupLabel}</span>
                                                        <span className="shrink-0 rounded-full bg-surface-strong px-2 py-0.5 text-caption tabular-nums text-muted-foreground">
                                                            {groupAccounts.length}
                                                        </span>
                                                    </div>
                                                    <span className={cn('shrink-0 text-small font-semibold tabular-nums', total < 0 ? 'text-expense' : 'text-foreground')}>
                                                        {formatCurrency(total)}
                                                    </span>
                                                </div>
                                            </AccordionTrigger>
                                            <AccordionContent className="px-3 pb-3">
                                                <div className="grid gap-2">
                                                    {groupAccounts.map(account => (
                                                        <div key={account.id} className="group flex flex-col gap-3 rounded-xl border border-border/70 bg-surface/50 p-3 transition-colors duration-feedback ease-vault hover:border-primary/30 hover:bg-surface md:flex-row md:items-center md:justify-between">
                                                            <div className="flex min-w-0 items-center gap-3">
                                                                <IconBadge
                                                                    icon={TYPE_META[account.type]?.icon ?? Landmark}
                                                                    tone={TYPE_META[account.type]?.tone ?? 'primary'}
                                                                    size="md"
                                                                />
                                                                <div className="min-w-0">
                                                                    <div className="truncate text-small font-medium text-foreground">{account.name}</div>
                                                                    <div className="truncate text-caption text-muted-foreground">
                                                                        {account.symbol || (account.subType ? categoryLabel(account.subType) : 'Ledger account')}
                                                                    </div>
                                                                </div>
                                                            </div>

                                                            <div className="flex items-center justify-between gap-2 md:justify-end md:gap-6">
                                                                <div className="text-right">
                                                                    <div className={cn('text-small font-semibold tabular-nums', Number(account.balance) < 0 ? 'text-expense' : 'text-foreground')}>
                                                                        {formatCurrency(Number(account.balance))}
                                                                    </div>
                                                                    <div className="text-caption text-muted-foreground">Balance</div>
                                                                </div>

                                                                <div className="flex items-center gap-0.5">
                                                                    <Button
                                                                        variant="ghost"
                                                                        size="icon"
                                                                        className="h-9 w-9 text-muted-foreground hover:bg-primary/10 hover:text-primary-strong"
                                                                        onClick={() => setLedgerDialog({ open: true, accountId: account.id, accountName: account.name })}
                                                                        title="View ledger"
                                                                        aria-label={`Open the ledger for ${account.name}`}
                                                                    >
                                                                        <FileText className="h-4 w-4" />
                                                                    </Button>
                                                                    <Button
                                                                        variant="ghost"
                                                                        size="icon"
                                                                        className="h-9 w-9 text-muted-foreground hover:bg-primary/10 hover:text-primary-strong"
                                                                        onClick={() => handleEdit(account)}
                                                                        title="Edit account"
                                                                        aria-label={`Edit ${account.name}`}
                                                                    >
                                                                        <Edit className="h-4 w-4" />
                                                                    </Button>
                                                                    <Button
                                                                        variant="ghost"
                                                                        size="icon"
                                                                        className="h-9 w-9 text-muted-foreground hover:bg-primary/10 hover:text-primary-strong"
                                                                        onClick={() => handleExportLedger(account.id, account.name)}
                                                                        title="Export this ledger as CSV"
                                                                        aria-label={`Export the ledger for ${account.name}`}
                                                                    >
                                                                        <FileSpreadsheet className="h-4 w-4" />
                                                                    </Button>
                                                                    <AlertDialog>
                                                                        <AlertDialogTrigger asChild>
                                                                            <Button
                                                                                variant="ghost"
                                                                                size="icon"
                                                                                className="h-9 w-9 text-destructive/70 hover:bg-destructive/10 hover:text-destructive"
                                                                                title="Delete account"
                                                                                aria-label={`Delete ${account.name}`}
                                                                            >
                                                                                <Trash2 className="h-4 w-4" />
                                                                            </Button>
                                                                        </AlertDialogTrigger>
                                                                        <AlertDialogContent>
                                                                            <AlertDialogHeader>
                                                                                <AlertDialogTitle>Delete Account?</AlertDialogTitle>
                                                                                <AlertDialogDescription>
                                                                                    Accounts with no transactions are deleted. If this account has transactions, you can archive it or permanently delete it instead.
                                                                                </AlertDialogDescription>
                                                                            </AlertDialogHeader>
                                                                            <AlertDialogFooter>
                                                                                <AlertDialogCancel>Cancel</AlertDialogCancel>
                                                                                <AlertDialogAction onClick={() => handleDelete(account)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                                                                    Delete
                                                                                </AlertDialogAction>
                                                                            </AlertDialogFooter>
                                                                        </AlertDialogContent>
                                                                    </AlertDialog>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </AccordionContent>
                                        </AccordionItem>
                                    ))}
                                </Accordion>
                            )}
                        </TabsContent>
                    );
                })}
            </Tabs>

            <LedgerViewDialog
                open={ledgerDialog.open}
                onOpenChange={(open) => setLedgerDialog(prev => ({ ...prev, open }))}
                accountId={ledgerDialog.accountId}
                accountName={ledgerDialog.accountName}
                onAccountChange={(id: number, name: string) => setLedgerDialog({ open: true, accountId: id, accountName: name })}
            />
            {accountDeleteDialog}
        </div>
    );
}

