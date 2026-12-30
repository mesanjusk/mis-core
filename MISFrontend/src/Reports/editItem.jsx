import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import axios from '../apiClient.js';
import { ItemDesignsButton } from '../Components/itemDesigns/ItemDesignsDialog';
import { useListNames } from '../utils/masterLists';
import ItemWorkSteps from '../Components/orders/ItemWorkSteps';
import ItemPricesButton from '../Components/itemPrices/ItemPricesButton';

const box = 'mt-1 block w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5';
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
        });
    };

    return (
        <div className="bg-white-100">
            <h2 className="text-xl font-bold mb-4">Edit Item</h2>
            <form onSubmit={handleSaveChanges}>
            <div className="self-start bg-white p-2 w-100 mb-2 rounded-lg">
                <label>Item Name</label>
                <br></br>
                <input
                       className={box}
                       type="text"
                        value={values.Item_name}
                      onChange={(e) => setValues({ ...values, Item_name: e.target.value })}
                      required
                />

                 <br></br>
                <label>Item Group</label>
                <br></br>
                <select
                    className={box}
                    value={values.Item_group}
                    onChange={(e) => setValues({ ...values, Item_group: e.target.value })}
                    required
                >
                    {groupOptions.map((group, index) => (
                        <option key={index} value={group}>
                            {group}
                        </option>
                    ))}
                </select>
                <br></br>
                <div className="grid grid-cols-2 gap-2 my-2">
                    {DETAILS.map(([k, label, kind]) => (
                        <label key={k} className={k === 'description' ? 'col-span-2' : ''}>{label}
                            {kind ? (
                                <select className={box} value={values[k]} onChange={(e) => setValues({ ...values, [k]: e.target.value })}>
                                    {(kind === 'units' ? [...new Set([values.unit, ...units])].filter(Boolean).map((u) => [u, u]) : kind).map(([v, text]) => <option key={v} value={v}>{text}</option>)}
                                </select>
                            ) : <input className={box} type={NUMBERS.includes(k) ? 'number' : 'text'} min="0" step="any" value={values[k]} onChange={(e) => setValues({ ...values, [k]: e.target.value })} />}
                        </label>
                    ))}
                </div>
                {item?.Item_uuid && (item.itemType || 'finished_item') === 'finished_item' && <ItemDesignsButton itemUuid={item.Item_uuid} itemName={item.Item_name} />}
                <ItemPricesButton itemId={itemId} />
                {item?.Item_uuid && (item.itemType || 'finished_item') === 'finished_item' && <ItemWorkSteps key={item.Item_uuid} item={item} />}
                <button type="submit" className="mt-3 mr-2 rounded-lg bg-gray-900 px-4 py-2 font-semibold text-white">Save Changes</button>
                    <button type="button" className="mt-3 rounded-lg border border-gray-300 px-4 py-2 font-semibold" onClick={closeModal}>Cancel</button>
                </div>
            </form>
        </div>
    );
}
