import { useState, useEffect } from 'react';
import PropTypes from 'prop-types';
import toast from 'react-hot-toast';
import { MenuItem, Stack, TextField } from '@mui/material';
import axios from '../apiClient.js';
import { ItemDesignsButton } from '../Components/itemDesigns/ItemDesignsDialog';
import { useListNames } from '../utils/masterLists';
import ItemWorkSteps from '../Components/orders/ItemWorkSteps';
import ItemPricesButton from '../Components/itemPrices/ItemPricesButton';
import EditFormDialog, { FieldRow } from '../Components/ui/EditFormDialog';

const NUMBERS = ['defaultPurchaseRate', 'defaultSaleRate', 'reorderLevel'];
// field, label, choices, usual value
const DETAILS = [
    ['itemType', 'Item Type', [['finished_item', 'Finished Item'], ['raw_material', 'Raw Material'], ['service', 'Service'], ['consumable', 'Consumable']], 'finished_item'],
    ['unit', 'Unit', 'units', 'Nos'],
    ['defaultPurchaseRate', 'Purchase Rate', null, 0],
    ['defaultSaleRate', 'Sale Rate', null, 0],
    ['reorderLevel', 'Reorder Level', null, 0],
    ['executionMode', 'Execution Mode', [['stock', 'Stock'], ['purchase', 'Purchase'], ['in_house', 'In House'], ['vendor', 'Vendor'], ['hybrid', 'Hybrid']], 'stock'],
    ['description', 'Description', null, ''],
];

export default function EditItem({ itemId, closeModal }) {
    const [groupOptions, setGroupOptions] = useState([]);
    const [values, setValues] = useState({
       Item_name: '',
       Item_group: '',
       ...Object.fromEntries(DETAILS.map(([k]) => [k, ''])),
    });
    const units = useListNames('units');
    const [item, setItem] = useState(null);
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        axios.get("/api/itemgroup/GetItemgroupList")
            .then(res => {
                if (res.data.success) {
                    const options = res.data.result.map(item => item.Item_group);
                    setGroupOptions(options);
                }
            })
            .catch(err => {
                console.error("Error fetching item group options:", err);
            });
    }, []);

    useEffect(() => {
        if (itemId) {
            axios.get(`/api/items/${itemId}`)
                .then(res => {
                    if (res.data.success) {
                        const item = res.data.result;
                        setItem(item);
                        setValues({
                            Item_name: item.Item_name || '',
                            Item_group: item.Item_group || '',
                            ...Object.fromEntries(DETAILS.map(([k, , , usual]) => [k, item[k] ?? usual])),
                        });
                    }
                })
                .catch(err => console.error('Error fetching item data:', err));
        }
    }, [itemId]);

    const handleSaveChanges = (e) => {
        e.preventDefault();

        if (!values.Item_name || !values.Item_group) {
            toast.error('All fields are required.');
            return;
        }

        // Only what the user changed, so an approval shows exactly that.
        const usual = Object.fromEntries(DETAILS.map(([k, , , v]) => [k, v]));
        const changed = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, NUMBERS.includes(k) ? Number(v) || 0 : v]).filter(([k, v]) => v !== (item?.[k] ?? usual[k] ?? '')));
        if (!Object.keys(changed).length) { closeModal(); return; }
        setSaving(true);
        axios.put(`/api/items/update/${itemId}`, changed)
        .then(res => {
            if (res.data.success) {
                toast.success('Item updated successfully!');
                closeModal();
            }
        })
        .catch(err => {
            console.error('Error updating item:', err);
            if (err?.response?.data?.pendingApproval) closeModal();
            else toast.error(err?.response?.data?.message || 'Failed to update item.');
        })
        .finally(() => setSaving(false));
    };

    const set = (k) => (e) => setValues({ ...values, [k]: e.target.value });
    const groups = [...new Set([values.Item_group, ...groupOptions])].filter(Boolean);
    const choicesFor = (k, kind) => {
        const list = kind === 'units' ? units.map((u) => [u, u]) : kind;
        // A saved value outside the list stays selectable, so opening the item never changes it.
        return values[k] && !list.some(([v]) => v === values[k]) ? [[values[k], values[k]], ...list] : list;
    };
    const finished = item?.Item_uuid && (item.itemType || 'finished_item') === 'finished_item';

    return (
        <EditFormDialog title="Edit Item" subtitle={item?.Item_name} onClose={closeModal} onSubmit={handleSaveChanges} busy={saving}>
            <TextField size="small" label="Item Name" required value={values.Item_name} onChange={set('Item_name')} />
            <TextField select size="small" label="Item Group" required value={values.Item_group} onChange={set('Item_group')}>
                {groups.map((group) => <MenuItem key={group} value={group}>{group}</MenuItem>)}
            </TextField>
            <FieldRow>
                {DETAILS.filter(([k]) => k !== 'description').map(([k, label, kind]) => (kind ? (
                    <TextField key={k} select size="small" label={label} value={values[k]} onChange={set(k)}>
                        {choicesFor(k, kind).map(([v, text]) => <MenuItem key={v} value={v}>{text}</MenuItem>)}
                    </TextField>
                ) : (
                    <TextField key={k} size="small" label={label} type="number" inputProps={{ min: 0, step: 'any' }} value={values[k]} onChange={set(k)} />
                )))}
            </FieldRow>
            <TextField size="small" label="Description" value={values.description} onChange={set('description')} />
            <Stack spacing={1} alignItems="flex-start">
                {finished && <ItemDesignsButton itemUuid={item.Item_uuid} itemName={item.Item_name} />}
                <ItemPricesButton itemId={itemId} />
            </Stack>
            {finished && <ItemWorkSteps key={item.Item_uuid} item={item} />}
        </EditFormDialog>
    );
}

EditItem.propTypes = { itemId: PropTypes.string, closeModal: PropTypes.func.isRequired };
