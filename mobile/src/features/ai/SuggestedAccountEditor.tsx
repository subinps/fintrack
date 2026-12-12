import React, { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Button,
  SelectField,
  Text,
  TextField,
  type SelectOption,
} from '../../design-system';
import { space } from '../../design-system/tokens';
import { accountCategoryKind, defaultCategoryRows } from '../../lib/categories';
import type { Category } from '../../hooks/useQueries';
import type { MobileSuggestedAccountSpec } from '../../services/aiAgent';
import {
  CategoryAccountFields,
  EMPTY_CATEGORY_TERMS,
  type CategoryAccountTerms,
} from '../../components/CategoryAccountFields';

export const ACCOUNT_TYPE_OPTIONS: SelectOption<MobileSuggestedAccountSpec['type']>[] = [
  { value: 'EXPENSE', label: 'Expense category', icon: 'pricetag-outline' },
  { value: 'INCOME', label: 'Income source', icon: 'trending-up-outline' },
  { value: 'ASSET', label: 'Asset (Bank / Cash / Investment)', icon: 'wallet-outline' },
  { value: 'LIABILITY', label: 'Liability (Card / Loan)', icon: 'card-outline' },
  { value: 'EQUITY', label: 'Equity', icon: 'layers-outline' },
];

const DEFAULT_CATEGORY_ROWS = defaultCategoryRows();

export function SuggestedAccountEditor({
  spec,
  dynamicCategories,
  terms,
  disabled = false,
  onChange,
  onTermsChange,
  onCreateCategory,
}: {
  spec: MobileSuggestedAccountSpec;
  dynamicCategories: Category[];
  terms: CategoryAccountTerms;
  disabled?: boolean;
  onChange: (patch: Partial<MobileSuggestedAccountSpec>) => void;
  onTermsChange: (nextTerms: CategoryAccountTerms) => void;
  onCreateCategory: (name: string, type: string) => Promise<void>;
}) {
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [newCategoryDraft, setNewCategoryDraft] = useState('');
  const [savingCategory, setSavingCategory] = useState(false);

  const categoriesForType = useCallback(
    (type: MobileSuggestedAccountSpec['type'], currentSubType?: string) => {
      const defaults = DEFAULT_CATEGORY_ROWS.filter((c) => c.type === type).map((c) => c.name);
      const dynamic = dynamicCategories.filter((c) => c.type === type).map((c) => c.name);
      const list = Array.from(new Set([...defaults, ...dynamic])).sort((a, b) => a.localeCompare(b));
      const trimmed = currentSubType?.trim();
      if (trimmed && !list.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
        list.unshift(trimmed);
      }
      return list;
    },
    [dynamicCategories],
  );

  const availableCategories = categoriesForType(spec.type, spec.subType);
  const categoryOptions: SelectOption<string>[] = [
    ...availableCategories.map((cat) => ({
      value: cat,
      label: cat,
      icon: 'pricetags-outline' as const,
    })),
    {
      value: '__create_new__',
      label: '+ Create new category…',
      subtitle: `Add a custom ${spec.type.toLowerCase()} category`,
      icon: 'add-circle-outline' as const,
    },
  ];

  const resolvedSubType = spec.subType?.trim() || availableCategories[0] || '';
  const kind = accountCategoryKind(spec.type, resolvedSubType);
  const openingStr =
    spec.openingBalance !== undefined && Number.isFinite(spec.openingBalance)
      ? String(spec.openingBalance)
      : '';

  return (
    <View style={styles.root}>
      {spec.reason ? (
        <Text variant="caption" tone="muted">
          {spec.reason}
        </Text>
      ) : null}

      <TextField
        label="Account name"
        value={spec.name}
        editable={!disabled}
        onChangeText={(val) => onChange({ name: val })}
      />

      <SelectField
        label="Account type"
        value={spec.type}
        options={ACCOUNT_TYPE_OPTIONS}
        sheetTitle="Select account type"
        disabled={disabled}
        onChange={(nextType) => {
          const nextCats = categoriesForType(nextType);
          onChange({
            type: nextType,
            subType: nextCats[0] ?? '',
          });
          onTermsChange(EMPTY_CATEGORY_TERMS);
          if (creatingCategory) setCreatingCategory(false);
        }}
      />

      <SelectField
        label="Category"
        placeholder="Choose category…"
        value={resolvedSubType}
        options={categoryOptions}
        searchable={categoryOptions.length > 6}
        sheetTitle={`${spec.type} category`}
        disabled={disabled}
        onChange={(val) => {
          if (val === '__create_new__') {
            setCreatingCategory(true);
            setNewCategoryDraft('');
            return;
          }
          onChange({ subType: val });
          if (creatingCategory) setCreatingCategory(false);
        }}
      />

      {!disabled && creatingCategory ? (
        <View style={styles.newCategoryBox}>
          <TextField
            label={`New ${spec.type.toLowerCase()} category`}
            placeholder="e.g. Pet Care, Cloud Hosting"
            value={newCategoryDraft}
            onChangeText={setNewCategoryDraft}
            autoFocus
          />
          <View style={styles.rowActions}>
            <Button
              label="Save category"
              size="sm"
              icon="checkmark"
              loading={savingCategory}
              disabled={!newCategoryDraft.trim() || savingCategory}
              onPress={async () => {
                const clean = newCategoryDraft.trim();
                if (!clean) return;
                setSavingCategory(true);
                try {
                  await onCreateCategory(clean, spec.type);
                  onChange({ subType: clean });
                  setCreatingCategory(false);
                  setNewCategoryDraft('');
                } finally {
                  setSavingCategory(false);
                }
              }}
            />
            <Button
              label="Cancel"
              size="sm"
              variant="ghost"
              onPress={() => {
                setCreatingCategory(false);
                setNewCategoryDraft('');
              }}
            />
          </View>
        </View>
      ) : null}

      {spec.type === 'ASSET' || spec.type === 'LIABILITY' || spec.openingBalance !== undefined ? (
        <TextField
          label="Opening balance (₹)"
          placeholder="0.00"
          keyboardType="decimal-pad"
          amount
          value={openingStr}
          editable={!disabled}
          onChangeText={(val) =>
            onChange({
              openingBalance: val.trim() === '' ? undefined : Number(val),
            })
          }
        />
      ) : null}

      {!disabled && kind ? (
        <CategoryAccountFields
          type={spec.type}
          subType={resolvedSubType}
          terms={terms}
          onChange={onTermsChange}
          openingBalance={openingStr}
          onOpeningBalanceChange={(nextVal) =>
            onChange({
              openingBalance: nextVal.trim() === '' ? undefined : Number(nextVal),
            })
          }
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    gap: space.xs,
  },
  newCategoryBox: {
    gap: space.xs,
    paddingTop: space.xs,
  },
  rowActions: {
    flexDirection: 'row',
    gap: space.xs,
    alignItems: 'center',
    flexWrap: 'wrap',
  },
});
