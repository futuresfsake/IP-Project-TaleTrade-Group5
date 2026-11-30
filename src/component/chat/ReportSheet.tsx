// Bottom sheet for reporting a reader: pick a reason, optionally explain.
import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme/colors';
import { AppButton, Chip, Field } from '../feed/ui';
import { MAX_REPORT_DETAILS, REPORT_REASONS } from '../../services/safetyService';
import type { ReportReason } from '../../types';

interface ReportSheetProps {
  visible: boolean;
  name: string;
  sending: boolean;
  onClose: () => void;
  onSubmit: (reason: ReportReason, details: string) => void;
}

const ReportSheet = ({ visible, name, sending, onClose, onSubmit }: ReportSheetProps) => {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');

  // Each report starts empty.
  useEffect(() => {
    if (!visible) {
      setReason(null);
      setDetails('');
    }
  }, [visible]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={styles.root}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Dismiss" />
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <Text style={styles.title}>Report {name}</Text>
            <Text style={styles.hint}>The TaleTrade team reviews reports. {name} isn’t told who sent it.</Text>
            <View style={styles.reasons}>
              {REPORT_REASONS.map(r => (
                <Chip key={r.value} label={r.label} selected={reason === r.value} onPress={() => setReason(r.value)} />
              ))}
            </View>
            <Field
              label="Details (optional)"
              value={details}
              onChangeText={setDetails}
              multiline
              maxLength={MAX_REPORT_DETAILS}
              placeholder="What happened?"
            />
            <AppButton
              label="Send report"
              disabled={!reason}
              loading={sending}
              onPress={() => reason && onSubmit(reason, details)}
            />
            <AppButton variant="ghost" label="Cancel" onPress={onClose} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.scrim },
  sheet: { maxHeight: '85%', backgroundColor: colors.cream, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  content: { padding: 24, paddingBottom: 32, gap: 14 },
  title: { fontSize: 20, fontWeight: '800', color: colors.heading },
  hint: { fontSize: 13, color: colors.body, lineHeight: 19 },
  reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

export default ReportSheet;
