import { useState, useEffect } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import { Checkbox, FormControlLabel, MenuItem, Stack, TextField } from '@mui/material';
import {
    fetchCustomerGroups,
    fetchCustomerById,
    updateCustomer,
} from '../services/customerService.js';
import { purposeOf } from '../utils/masterLists';
import { CAPABILITY_LABELS } from '../constants/orderStages';
import EditFormDialog, { FieldRow } from '../Components/ui/EditFormDialog';
import MultiPick from '../Components/ui/MultiPick';

const CAPABILITY_OPTIONS = Object.keys(CAPABILITY_LABELS);

const getFyStartDate = () => {
    const now = new Date();
    const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return `${year}-04-01`;
};

export default function EditCustomer({ customerId, closeModal }) {
    const [groupOptions, setGroupOptions] = useState([]);
    const [groups, setGroups] = useState([]);
    const [values, setValues] = useState({
        Customer_name: '',
        Mobile_number: '',
        Email: '',
        Customer_group: '',
        Status: 'active',
        Tags: [],
        PartyRoles: ['customer'],
        LastInteraction: '',
        Capabilities: [],
    });
    // The text as typed, so a comma can be typed; the list is read from it.
    const [tagsText, setTagsText] = useState('');
    const [saving, setSaving] = useState(false);
    const [hasOpeningBalance, setHasOpeningBalance] = useState(false);
    const [openingBalance, setOpeningBalance] = useState('');
    const [openingBalanceType, setOpeningBalanceType] = useState('debit');
    const [openingBalanceDate, setOpeningBalanceDate] = useState(getFyStartDate());

    useEffect(() => {
        fetchCustomerGroups()
            .then(res => {
                if (res.data.success) {
                    setGroupOptions(res.data.result.map(item => item.Customer_group));
                    setGroups(res.data.result);
                }
            })
            .catch(err => console.error("Error fetching customer group options:", err));
    }, []);

    useEffect(() => {
        if (customerId) {
            fetchCustomerById(customerId)
                .then(res => {
                    if (res.data.success) {
                        const customer = res.data.result;
                        setValues({
                            Customer_name: customer.Customer_name || '',
                            Mobile_number: customer.Mobile_number || '',
                            Email: customer.Email || '',
                            Customer_group: customer.Customer_group || '',
                            Status: customer.Status || 'active',
                            Tags: customer.Tags || [],
                            PartyRoles: Array.isArray(customer.PartyRoles) && customer.PartyRoles.length
                                ? customer.PartyRoles
                                : ['customer'],
                            LastInteraction: customer.LastInteraction || '',
                            Capabilities: customer.Capabilities || [],
                        });
                        setTagsText((customer.Tags || []).join(', '));
                        const ob = Number(customer.Opening_balance) || 0;
                        if (ob > 0) {
                            setHasOpeningBalance(true);
                            setOpeningBalance(String(ob));
                            setOpeningBalanceType(customer.Opening_balance_type || 'debit');
                            const obDate = customer.Opening_balance_date
                                ? new Date(customer.Opening_balance_date).toISOString().slice(0, 10)
                                : getFyStartDate();
                            setOpeningBalanceDate(obDate);
                        }
                    }
                })
                .catch(err => console.error('Error fetching customer data:', err));
        }
    }, [customerId]);

    const handleRoleToggle = (role) => {
        setValues((prev) => {
            const exists = prev.PartyRoles.includes(role);
            const next = exists
                ? prev.PartyRoles.filter((r) => r !== role)
                : [...prev.PartyRoles, role];
            return { ...prev, PartyRoles: next.length ? next : ['customer'] };
        });
    };

    const handleSaveChanges = (e) => {
        e.preventDefault();

        if (!values.Customer_name || !values.Customer_group) {
            return;
        }

        const payload = {
            ...values,
            Tags: [...new Set([...(values.Tags || []), ...(values.PartyRoles || [])])],
            Opening_balance: hasOpeningBalance && openingBalance && Number(openingBalance) > 0
                ? Number(openingBalance)
                : 0,
            Opening_balance_type: openingBalanceType,
            Opening_balance_date: hasOpeningBalance && openingBalanceDate ? openingBalanceDate : null,
        };

        setSaving(true);
        updateCustomer(customerId, payload)
            .then(res => {
                if (res.data.success) {
                    toast.success('Customer updated successfully!');
                    closeModal();
                }
            })
            .catch(err => {
                console.error('Error updating customer:', err);
                toast.error('Failed to update customer.');
            })
            .finally(() => setSaving(false));
    };

    const set = (patch) => setValues((prev) => ({ ...prev, ...patch }));
    const groupNames = [...new Set([values.Customer_group, ...groupOptions])].filter(Boolean);

    return (
        <EditFormDialog title="Edit Customer / Party" subtitle={values.Customer_name} onClose={closeModal} onSubmit={handleSaveChanges} busy={saving}>
            <TextField size="small" label="Customer / Party Name" required value={values.Customer_name} onChange={(e) => set({ Customer_name: e.target.value })} />
            <FieldRow>
                <TextField size="small" label="Mobile Number" value={values.Mobile_number} onChange={(e) => set({ Mobile_number: e.target.value })} />
                <TextField size="small" label="Email" type="email" helperText="Filled in for you when you send an email" value={values.Email} onChange={(e) => set({ Email: e.target.value })} />
                <TextField select size="small" label="Customer Group" required value={values.Customer_group} onChange={(e) => set({ Customer_group: e.target.value })}>
                    {groupNames.map((group) => <MenuItem key={group} value={group}>{group}</MenuItem>)}
                </TextField>
                <TextField select size="small" label="Status" required value={values.Status} onChange={(e) => set({ Status: e.target.value })}>
                    {[...new Set(['active', 'inactive', values.Status])].map((v) => <MenuItem key={v} value={v}>{v.charAt(0).toUpperCase() + v.slice(1)}</MenuItem>)}
                </TextField>
            </FieldRow>
            <Stack direction="row" flexWrap="wrap">
                <FormControlLabel label="Use as Customer" control={<Checkbox size="small" checked={values.PartyRoles.includes('customer')} onChange={() => handleRoleToggle('customer')} />} />
                <FormControlLabel label="Use as Vendor" control={<Checkbox size="small" checked={values.PartyRoles.includes('vendor')} onChange={() => handleRoleToggle('vendor')} />} />
            </Stack>
            {purposeOf(groups, values.Customer_group) === 'payable' && (
                <MultiPick
                    label="Works On (Stages)"
                    options={CAPABILITY_OPTIONS}
                    labels={CAPABILITY_LABELS}
                    value={values.Capabilities}
                    onChange={(next) => set({ Capabilities: next })}
                    helperText="Needed for this party to appear in the assign menu for these stages."
                />
            )}
            <FieldRow>
                <TextField
                    size="small"
                    label="Tags"
                    helperText="Separate with commas"
                    value={tagsText}
                    onChange={(e) => { setTagsText(e.target.value); set({ Tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) }); }}
                />
                <TextField size="small" label="Last Interaction" type="datetime-local" InputLabelProps={{ shrink: true }} value={values.LastInteraction} onChange={(e) => set({ LastInteraction: e.target.value })} />
            </FieldRow>
            <FormControlLabel label="Has Opening Balance" control={<Checkbox size="small" checked={hasOpeningBalance} onChange={(e) => setHasOpeningBalance(e.target.checked)} />} />
            {hasOpeningBalance && (
                <>
                    <FieldRow>
                        <TextField size="small" label="Opening Balance Amount" type="number" inputProps={{ min: 0, step: '0.01' }} value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} />
                        <TextField select size="small" label="Dr / Cr" value={openingBalanceType} onChange={(e) => setOpeningBalanceType(e.target.value)}>
                            <MenuItem value="debit">Debit (Dr)</MenuItem>
                            <MenuItem value="credit">Credit (Cr)</MenuItem>
                        </TextField>
                    </FieldRow>
                    <TextField size="small" label="Opening Balance Date" type="date" InputLabelProps={{ shrink: true }} helperText="Usually 1 April of the current financial year" value={openingBalanceDate} onChange={(e) => setOpeningBalanceDate(e.target.value)} />
                </>
            )}
        </EditFormDialog>
    );
}

EditCustomer.propTypes = { customerId: PropTypes.string, closeModal: PropTypes.func.isRequired };
