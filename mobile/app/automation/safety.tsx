import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import {
  ChoiceCard,
  Screen,
  SectionHeader,
  useSnackbar,
  useTheme,
} from '../../src/design-system';
import { space } from '../../src/design-system/tokens';
import {
  getAiAgentPreferences,
  setAiAgentPreferences,
  type AiWriteMode,
  type AiWritePolicy,
} from '../../src/services/aiProviders';

export default function AiSafetySettingsScreen() {
  const { colors } = useTheme();
  const snackbar = useSnackbar();
  const [writePolicy, setWritePolicy] = useState<AiWritePolicy>('AUTO');
  const [writeMode, setWriteMode] = useState<AiWriteMode>('DRAFT');

  useEffect(() => {
    void getAiAgentPreferences().then((prefs) => {
      setWritePolicy(prefs.writePolicy);
      setWriteMode(prefs.writeMode);
    });
  }, []);

  const handlePolicyChange = async (next: AiWritePolicy) => {
    setWritePolicy(next);
    await setAiAgentPreferences({ writePolicy: next });
    snackbar.show({
      message: next === 'CONFIRM' ? 'AI will ask before saving' : 'AI will auto-run matched entries',
    });
  };

  const handleModeChange = async (next: AiWriteMode) => {
    setWriteMode(next);
    await setAiAgentPreferences({ writeMode: next });
    snackbar.show({
      message: next === 'DRAFT' ? 'New entries save as Drafts' : 'New entries post directly',
    });
  };

  return (
    <Screen
      title="Safety & Approval"
      eyebrow="Writing rules"
      subtitle="Control confirmation prompts and where entries land"
      info="aiSafetyRules"
    >
      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Approval before saving"
          hint="Decide if AI shows a review card first"
          info="aiSafetyRules"
        />
        <View style={{ gap: space.sm }}>
          <ChoiceCard
            title="Ask before saving"
            subtitle="Preview paying account & category in chat before anything saves."
            icon="hand-left-outline"
            selected={writePolicy === 'CONFIRM'}
            onPress={() => void handlePolicyChange('CONFIRM')}
          />
          <ChoiceCard
            title="Run automatically"
            subtitle="Save drafts right away when account & category match (still asks if anything is missing)."
            icon="flash-outline"
            badge="Recommended"
            selected={writePolicy === 'AUTO'}
            onPress={() => void handlePolicyChange('AUTO')}
          />
        </View>
      </View>

      <View style={{ gap: space.sm }}>
        <SectionHeader
          title="Where new entries land"
          hint="Applies to both AI Chat and Auto-run"
        />
        <View style={{ gap: space.sm }}>
          <ChoiceCard
            title="Save as Draft"
            subtitle="Review drafted entries in Activity and approve before they update balances."
            icon="document-text-outline"
            badge="Recommended"
            selected={writeMode === 'DRAFT'}
            onPress={() => void handleModeChange('DRAFT')}
          />
          <ChoiceCard
            title="Save without asking"
            subtitle="Warning: AI posts directly to your accounts without review. You can undo later in Activity."
            icon="warning-outline"
            tone={colors.warning}
            selected={writeMode === 'DIRECT'}
            onPress={() => void handleModeChange('DIRECT')}
          />
        </View>
      </View>
    </Screen>
  );
}
