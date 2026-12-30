import { useState, useEffect } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import { Autocomplete, MenuItem, TextField } from '@mui/material';
import axios from '../apiClient.js';
import EditFormDialog, { FieldRow } from '../Components/ui/EditFormDialog';
import MultiPick from '../Components/ui/MultiPick';
import { CAPABILITY_LABELS } from '../constants/orderStages';

const CAPABILITY_OPTIONS = Object.keys(CAPABILITY_LABELS);

export default function EditUser({ userId, closeModal }) {
    const [groupOptions, setGroupOptions] = useState([]);
    const [taskGroupOptions, setTaskGroupOptions] = useState([]);
    const [accounts, setAccounts] = useState([]);
    const [saving, setSaving] = useState(false);
    const [values, setValues] = useState({
        User_name: '',
        Mobile_number: '',
        User_group: '',
        Allowed_Task_Groups: [],
        Capabilities: [],
        AccountID: '',
    });

    useEffect(() => {
        axios.get("/api/usergroup/GetUsergroupList")
            .then(res => {
                if (res.data.success) {
                    const options = res.data.result.map(item => item.User_group);
                    setGroupOptions(options);
                }
            })
            .catch(() => {
                toast.error("Failed to load user groups");
            });

        axios.get("/api/taskgroup/GetTaskgroupList")
            .then(res => {
                if (res.data.success) {
                    const taskOptions = res.data.result.map(t => t.Task_group);
                    setTaskGroupOptions(taskOptions);
                }
            })
            .catch(() => {
                toast.error("Failed to load task groups");
            });

        axios.get("/api/accounts")
            .then(res => {
                const rows = Array.isArray(res.data?.accounts) ? res.data.accounts : [];
                setAccounts(rows.filter((account) => account?.Account_uuid && account?.Account_name));
            })
            .catch(() => {
                setAccounts([]);
            });
    }, []);

    useEffect(() => {
        if (userId) {
            axios.get(`/api/users/${userId}`)
                .then(res => {
                    if (res.data.success) {
                        const user = res.data.result;
                        setValues({
                            User_name: user.User_name || '',
                            Mobile_number: user.Mobile_number || '',
                            User_group: user.User_group || '',
                            Allowed_Task_Groups: user.Allowed_Task_Groups || [],
                            Capabilities: user.Capabilities || [],
                            AccountID: user.AccountID || '',
                        });
                    }
                })
                .catch(() => {
                    toast.error("Failed to load user data");
                });
        }
    }, [userId]);

    const set = (patch) => setValues((prev) => ({ ...prev, ...patch }));

    const handleSaveChanges = async (e) => {
        e.preventDefault();

        const phonePattern = /^[6-9]\d{9}$/;

        if (!values.User_name || !values.Mobile_number || !values.User_group) {
            toast.error("Enter the name, mobile number and user group");
            return;
        }

        if (!phonePattern.test(values.Mobile_number)) {
            toast.error("Enter valid 10-digit mobile number");
            return;
        }

        setSaving(true);
        try {
            const res = await axios.put(`/api/users/update/${userId}`, {
                User_name: values.User_name,
                Mobile_number: values.Mobile_number,
                User_group: values.User_group,
                AccountID: values.AccountID || '',
                Allowed_Task_Groups: values.Allowed_Task_Groups,
                Capabilities: values.Capabilities,
            });

            if (res.data.success) {
                toast.success("User updated successfully!");
                closeModal();
            } else {
                toast.error("Update failed");
            }
        } catch (err) {
            console.error(err);
            toast.error("Error updating user");
        } finally {
            setSaving(false);
        }
    };

    const groups = [...new Set([values.User_group, ...groupOptions])].filter(Boolean);

    return (
        <EditFormDialog title="Edit User" subtitle={values.User_name} onClose={closeModal} onSubmit={handleSaveChanges} busy={saving}>
            <FieldRow>
                <TextField size="small" label="User Name" required value={values.User_name} onChange={(e) => set({ User_name: e.target.value })} />
                <TextField size="small" label="Mobile Number" required inputProps={{ inputMode: 'numeric' }} value={values.Mobile_number} onChange={(e) => set({ Mobile_number: e.target.value })} />
            </FieldRow>
            <TextField select size="small" label="User Group" required value={values.User_group} onChange={(e) => set({ User_group: e.target.value })}>
                {groups.map((group) => <MenuItem key={group} value={group}>{group}</MenuItem>)}
            </TextField>
            <Autocomplete
                size="small"
                options={accounts}
                value={accounts.find((account) => account.Account_uuid === values.AccountID) || null}
                onChange={(_event, account) => set({ AccountID: account?.Account_uuid || '' })}
                getOptionLabel={(account) => [account?.Account_name, account?.Ledger_group_name || account?.Account_group].filter(Boolean).join(' — ')}
                isOptionEqualToValue={(option, value) => option.Account_uuid === value.Account_uuid}
                renderOption={(props, account) => <li {...props} key={account.Account_uuid}>{[account.Account_name, account.Ledger_group_name || account.Account_group].filter(Boolean).join(' — ')}</li>}
                renderInput={(params) => (
                    <TextField {...params} label="Linked Ledger Account" helperText={values.AccountID ? 'Linked to this staff member.' : 'No account linked yet.'} />
                )}
            />
            <MultiPick label="Allowed Task Groups" options={taskGroupOptions} value={values.Allowed_Task_Groups} onChange={(next) => set({ Allowed_Task_Groups: next })} />
            <MultiPick
                label="Works On (Stages)"
                options={CAPABILITY_OPTIONS}
                labels={CAPABILITY_LABELS}
                value={values.Capabilities}
                onChange={(next) => set({ Capabilities: next })}
                helperText="Shows this person in the assign menu for these stages. Leave empty to show them on every stage."
            />
        </EditFormDialog>
    );
}

EditUser.propTypes = { userId: PropTypes.string, closeModal: PropTypes.func.isRequired };
