import { useCallback, useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import { useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Alert, Button, Checkbox, FormControlLabel, LinearProgress, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { FullscreenAddFormLayout } from '../Components/ui';
import { compactCardSx } from '../Components/ui/addFormStyles';
import { FieldRow } from '../Components/ui/EditFormDialog';
import MultiPick from '../Components/ui/MultiPick';
import GroupForm, { Classification } from '../Components/ledgerGroups/GroupForm';
import { BankFields, GroupPicker, TaxAndAddress } from '../Components/ledgerGroups/ledgerFields';
import { EMPTY_DETAILS } from '../Components/ledgerGroups/partyDetails';
import { flatten } from '../Components/ledgerGroups/groupModel';
import { CAPABILITY_LABELS } from '../constants/orderStages';
import { useGrantedPermissions } from '../hooks/usePermission';
import { fetchGroupTree } from '../services/ledgerGroupService';
import { createLedger, fetchLedgerForm } from '../services/ledgerService';
import { errorText } from '../utils/orderNo';

const DEBTORS = '2060';
const ABOUT = {
  customer: 'A customer. Offered in orders, bills and receipts.',
  supplier: 'Someone you pay. Offered in payments, and for jobs of the stages you choose.',
  bank: 'Your own bank account. Offered as Received Via and Pay From.',
  cash: 'Your own cash. Offered as Received Via and Pay From.',
  account: 'Offered in receipts, payments and the Day Book.',
};

const fyStart = () => {
  const now = new Date();
  return `${now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1}-04-01`;
};
const blank = () => ({ Ledger_name: '', Ledger_group_uuid: '', Customer_group: '', Mobile_number: '', Email: '', both: false, Capabilities: [], tags: '', ...EMPTY_DETAILS, amount: '', side: '', date: fyStart() });

/** Create Ledger: a name and the group it is under. The group decides which fields there are. */
export default function AddCustomer({ onClose, onCreated, embedded = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const granted = useGrantedPermissions();
  const returnTo = location.state?.returnTo || location.state?.from || '/home';
  const wanted = embedded ? '' : location.state?.groupId || '';

  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [values, setValues] = useState(blank);
  const [nameError, setNameError] = useState('');
  const [busy, setBusy] = useState(false);
  const [groupRows, setGroupRows] = useState(null); // open "New group"
  const set = (more) => setValues((v) => ({ ...v, ...more }));

  const load = useCallback(async (pick) => {
    setError('');
    try {
      const { result } = (await fetchLedgerForm()).data;
      setForm(result);
      setValues((v) => {
        const has = (id) => result.groups.some((g) => g.id === id);
        const id = [pick, v.Ledger_group_uuid, wanted].find((i) => i && has(i)) || result.groups.find((g) => g.group_code === DEBTORS)?.id || '';
        return id === v.Ledger_group_uuid ? v : { ...v, Ledger_group_uuid: id, side: '', Customer_group: '' };
      });
    } catch (e) { setError(errorText(e, 'The ledger groups could not be loaded.')); }
  }, [wanted]);
  // The page stays open behind others, so again on each visit.
  useEffect(() => { load(wanted); }, [load, wanted, location.key]);

  const group = form?.groups.find((g) => g.id === values.Ledger_group_uuid) || null;
  const kind = group?.kind || '';
  const isParty = kind === 'customer' || kind === 'supplier';
  const side = values.side || group?.normal_balance.toLowerCase() || 'debit';
  // Groups of our own accounts and of people we pay are not kinds of customers.
  const categories = useMemo(() => (form?.categories || []).filter((c) => c.purpose !== 'bank' && (kind === 'supplier' ? c.purpose !== 'regular' : c.purpose !== 'payable')).map((c) => c.name), [form, kind]);
  const mobileWrong = Boolean(values.Mobile_number) && values.Mobile_number.length !== 10;

  const leave = (state) => { if (onClose) onClose(); else navigate(returnTo, { replace: true, state }); };

  async function save(e) {
    e.preventDefault();
    if (busy || !group || values.Ledger_name.trim().length < 2 || mobileWrong) return;
    setBusy(true); setNameError('');
    const amount = Number(values.amount) || 0;
    const body = {
      Ledger_name: values.Ledger_name.trim(), Ledger_group_uuid: group.id, Alias: values.Alias,
      ...(isParty ? {
        Mobile_number: values.Mobile_number, Email: values.Email.trim(), PartyRoles: values.both ? ['customer', 'vendor'] : [kind === 'supplier' ? 'vendor' : 'customer'],
        Address: values.Address, State: values.State, Pincode: values.Pincode, GSTIN: values.GSTIN, PAN: values.PAN,
        Tags: values.tags.split(',').map((t) => t.trim()).filter(Boolean), ...(values.Customer_group ? { Customer_group: values.Customer_group } : {}),
      } : {}),
      ...(kind === 'supplier' ? { Capabilities: values.Capabilities } : {}),
      ...(kind === 'supplier' || kind === 'bank' ? { Bank: values.Bank } : {}),
      ...(amount > 0 ? { Opening_balance: amount, Opening_balance_type: side, Opening_balance_date: values.date } : {}),
    };
    try {
      const { result } = (await createLedger(body)).data;
      if (amount > 0 && !result.opening_balance_posted) toast.error(`${result.name} is saved, but not its opening balance. Enter it again by editing the ledger or on the Opening Balance page.`, { duration: 9000 });
      else toast.success(`${result.name} is created under ${group.group_name}`);
      setValues({ ...blank(), Ledger_group_uuid: group.id });
      setBusy(false);
      onCreated?.({ Customer_name: result.name, Customer_uuid: result.id, kind: result.kind });
      leave({ ...location.state, refreshCustomers: true, createdLedger: result.id });
    } catch (err) {
      const message = errorText(err, 'The ledger could not be created.');
      if (err?.response?.status === 409 && !/mobile/i.test(message)) setNameError(message); else toast.error(message);
      setBusy(false);
    }
  }

  async function newGroup() {
    try { setGroupRows(flatten((await fetchGroupTree()).data.result)); } catch (e) { toast.error(errorText(e, 'The ledger groups could not be loaded.')); }
  }

  return (
    <>
      <FullscreenAddFormLayout onSubmit={save} onClose={() => leave(location.state || {})} submitLabel={busy ? 'Saving…' : 'Create ledger'} cancelLabel="Close" embedded={embedded}
        busy={busy} disableSubmit={!group || values.Ledger_name.trim().length < 2 || mobileWrong}>
        <Paper sx={{ ...compactCardSx, p: 2 }}>
          <Stack spacing={1.75}>
            {!embedded && <Typography variant="h6" component="h1">Create Ledger</Typography>}
            {error && <Alert severity="error" action={<Button size="small" onClick={() => load()}>Try again</Button>}>{error}</Alert>}
            {!form && !error && <LinearProgress />}
            {form && !form.groups.length && <Alert severity="warning">The ledger groups are being set up. Open this page again in a minute.</Alert>}
            <FieldRow>
              <TextField size="small" autoFocus required label="Name" value={values.Ledger_name} inputProps={{ maxLength: 80 }} error={Boolean(nameError)} helperText={nameError || undefined} onChange={(e) => { set({ Ledger_name: e.target.value }); setNameError(''); }} />
              <TextField size="small" label="Alias" value={values.Alias} inputProps={{ maxLength: 80 }} onChange={(e) => set({ Alias: e.target.value })} />
            </FieldRow>
            <Stack direction="row" gap={1}>
              <GroupPicker groups={form?.groups || []} value={values.Ledger_group_uuid} onChange={(id) => set({ Ledger_group_uuid: id, side: '', Customer_group: '' })} fullWidth />
              {granted('canCreateLedgerGroups') && <Button variant="outlined" sx={{ flexShrink: 0 }} onClick={newGroup} disabled={!form}>New group</Button>}
            </Stack>
            {group && <Typography variant="body2" color="text.secondary">{ABOUT[kind]}</Typography>}
            <Classification of={group} />
          </Stack>
        </Paper>

        {isParty && (
          <Section title={kind === 'supplier' ? 'Supplier details' : 'Customer details'}>
            <FieldRow>
              <TextField size="small" label="Mobile Number" value={values.Mobile_number} error={mobileWrong} helperText={mobileWrong ? 'The mobile number has 10 digits.' : undefined} inputProps={{ maxLength: 10, inputMode: 'numeric' }} onChange={(e) => set({ Mobile_number: e.target.value.replace(/\D/g, '') })} />
              <TextField size="small" label="Email" type="email" value={values.Email} onChange={(e) => set({ Email: e.target.value })} />
            </FieldRow>
            <TaxAndAddress values={values} set={set} />
            <FieldRow>
              <TextField size="small" select label="Customer Group" value={values.Customer_group} onChange={(e) => set({ Customer_group: e.target.value })} SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }}>
                <MenuItem value="">Usual group</MenuItem>
                {categories.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
              </TextField>
              <TextField size="small" label="Tags" helperText="Separate with commas" value={values.tags} onChange={(e) => set({ tags: e.target.value })} />
            </FieldRow>
            {kind === 'supplier' && <MultiPick label="Works On (Stages)" options={Object.keys(CAPABILITY_LABELS)} labels={CAPABILITY_LABELS} value={values.Capabilities} onChange={(Capabilities) => set({ Capabilities })} helperText="Needed to give this party jobs of these stages." />}
            <FormControlLabel label={kind === 'supplier' ? 'Also a customer' : 'Also a supplier'} control={<Checkbox size="small" checked={values.both} onChange={(e) => set({ both: e.target.checked })} />} />
          </Section>
        )}

        {(kind === 'bank' || kind === 'supplier') && <Section title="Bank details"><BankFields value={values.Bank} onChange={(Bank) => set({ Bank })} /></Section>}

        {form?.may_post_opening_balance && group && (
          <Section title="Opening balance">
            <FieldRow>
              <TextField size="small" label="Amount (₹)" type="number" value={values.amount} inputProps={{ min: 0, step: '0.01' }} onChange={(e) => set({ amount: e.target.value })} />
              <TextField size="small" select label="Dr / Cr" value={side} onChange={(e) => set({ side: e.target.value })}>
                <MenuItem value="debit">Dr (Debit)</MenuItem>
                <MenuItem value="credit">Cr (Credit)</MenuItem>
              </TextField>
            </FieldRow>
            {Number(values.amount) > 0 && <TextField size="small" label="As on" type="date" value={values.date} InputLabelProps={{ shrink: true }} onChange={(e) => set({ date: e.target.value })} />}
          </Section>
        )}
      </FullscreenAddFormLayout>
      {/* Beside the form, not in it: saving a group must not save the ledger. */}
      {groupRows && <GroupForm rows={groupRows} parentId={values.Ledger_group_uuid} onClose={() => setGroupRows(null)} onDone={(_, made) => load(made?.id)} />}
    </>
  );
}
AddCustomer.propTypes = { onClose: PropTypes.func, onCreated: PropTypes.func, embedded: PropTypes.bool };

function Section({ title, children }) {
  return <Paper sx={{ ...compactCardSx, p: 2 }}><Stack spacing={1.75}><Typography variant="subtitle2" component="h2">{title}</Typography>{children}</Stack></Paper>;
}
Section.propTypes = { title: PropTypes.string.isRequired, children: PropTypes.node };
