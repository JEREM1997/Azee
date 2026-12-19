import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useAdmin } from '../context/AdminContext';
import {
  createOrder,
  deleteOrder,
  fetchOrders,
  updateOrder,
  updateOrderProduction,
} from '../services/ordersService';
import { BoxConfiguration, DonutVariety, Order, OrderLineItem, OrderPaymentStatus, OrderType, Store } from '../types';
import { ShoppingCart } from 'lucide-react';
import { MetricStrip, PageHeader } from '../components/PageExperience';
import ContentSkeleton from '../components/ContentSkeleton';

interface OrderFormState {
  customerName: string;
  customerPhone: string;
  companyName: string;
  deliveryAddress: string;
  billingAddress: string;
  deliveryDate: string;
  storeId: string;
  orderType: OrderType;
  paymentStatus: OrderPaymentStatus;
  conditioning: string;
  handledBy: string;
  deliveredBy: string;
  comments: string;
  items: OrderLineItem[];
}

const paymentStatusLabels: Record<OrderPaymentStatus, string> = {
  deja_paye: 'Déjà payé',
  a_facturer: 'À facturer',
  a_la_livraison: 'À la livraison',
};

const orderTypeLabels: Record<OrderType, string> = {
  retail: 'Retail',
  b2b: 'B2B',
};

const conditioningOptions = ['Boite 3', 'Boite 6', 'Boite 12', 'Sachet individuel'];
// Conditioning stored on box lines: the box is its own packaging.
const BOX_CONDITIONING = 'Boîte';

const formatConditioningLabel = (conditioning: string) => {
  if (conditioning === 'Boite 3') return 'Boîte 3';
  if (conditioning === 'Boite 6') return 'Boîte 6';
  if (conditioning === 'Boite 12') return 'Boîte 12';
  if (conditioning === 'Sachet individuel') return 'Sachet individuel';
  return conditioning;
};

const buildInitialForm = (storeId: string, catalogue: DonutVariety[]): OrderFormState => {
  const defaultDelivery = new Date();
  defaultDelivery.setDate(defaultDelivery.getDate() + 1);
  const firstVariety = catalogue[0];

  return {
    customerName: '',
    customerPhone: '',
    companyName: '',
    deliveryAddress: '',
    billingAddress: '',
    deliveryDate: defaultDelivery.toISOString().split('T')[0],
    storeId,
    orderType: 'retail',
    paymentStatus: 'a_facturer',
    conditioning: 'Boite 12',
    handledBy: '',
    deliveredBy: '',
    comments: '',
    items: firstVariety
      ? [{ varietyId: firstVariety.id, quantity: 12, conditioning: 'Boite 12' }]
      : [],
  };
};

const ORDERS_DRAFT_STORAGE_KEY = 'orders-form-draft-v1';

const sanitizeItems = (items: OrderLineItem[], catalogue: DonutVariety[], boxCatalogue: BoxConfiguration[] = []): OrderLineItem[] => {
  if (!catalogue.length) return [];

  const defaultVarietyId = catalogue[0].id;
  const allowedVarietyIds = new Set(catalogue.map((entry) => entry.id));
  const allowedBoxIds = new Set(boxCatalogue.map((entry) => entry.id));

  return items
    .filter((item) => Number(item.quantity) > 0)
    .map((item) => item.boxId && allowedBoxIds.has(item.boxId) ? ({
      varietyId: '',
      boxId: item.boxId,
      quantity: Number(item.quantity),
      conditioning: BOX_CONDITIONING,
    }) : ({
      varietyId: allowedVarietyIds.has(item.varietyId) ? item.varietyId : defaultVarietyId,
      quantity: Number(item.quantity) > 0 ? Number(item.quantity) : 1,
      conditioning: item.conditioning || 'Boite 6',
    }));
};

const OrdersPage: React.FC = () => {
  const { user, isAdmin, isProduction } = useAuth();
  const { stores, varieties, boxes, loading: adminLoading, error: adminError, refresh } = useAdmin();

  const [form, setForm] = useState<OrderFormState | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(true);
  const [ordersReady, setOrdersReady] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [successMessage, setSuccessMessage] = useState('');
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);

  const isStoreUser = user?.role === 'store';
  const canManageOrders = isAdmin || isProduction;

  const catalogue = useMemo(
    () => varieties.filter((variety) => variety.isActive && variety.isOrderable !== false),
    [varieties]
  );

  const boxCatalogue = useMemo(() => (boxes || []).filter((box) => box.isActive), [boxes]);
  const productLabel = (item: OrderLineItem) =>
    item.boxId
      ? (boxes || []).find((box) => box.id === item.boxId)?.name || 'Boîte'
      : catalogue.find((entry) => entry.id === item.varietyId)?.name || item.varietyId;

  const storeOptions = useMemo<Store[]>(() => {
    const activeStores = stores.filter((store) => store.isActive);

    if (!isStoreUser) return activeStores;
    if (!user?.storeIds?.length) return [];

    return activeStores.filter((store) => user.storeIds?.includes(store.id));
  }, [isStoreUser, stores, user?.storeIds]);

  const preferredStoreId = useMemo(() => {
    if (isStoreUser && user?.storeIds?.length) {
      const assignedStore = storeOptions.find((store) => user.storeIds?.includes(store.id));
      if (assignedStore) return assignedStore.id;
    }

    return storeOptions[0]?.id || '';
  }, [isStoreUser, storeOptions, user?.storeIds]);

  useEffect(() => {
    if (adminLoading) return;

    if (!catalogue.length || !storeOptions.length) {
      setForm(null);
      return;
    }

    const initialForm = buildInitialForm(preferredStoreId, catalogue);
    const storedDraft = window.sessionStorage.getItem(ORDERS_DRAFT_STORAGE_KEY);

    if (!storedDraft) {
      setForm(initialForm);
      return;
    }

    try {
      const parsedDraft = JSON.parse(storedDraft) as Partial<OrderFormState> & {
        editingOrderId?: string | null;
      };
      const allowedStoreIds = new Set(storeOptions.map((store) => store.id));
      const safeStoreId =
        typeof parsedDraft.storeId === 'string' && allowedStoreIds.has(parsedDraft.storeId)
          ? parsedDraft.storeId
          : preferredStoreId;
      const safeOrderType = parsedDraft.orderType === 'b2b' ? 'b2b' : 'retail';
      const safePaymentStatus =
        parsedDraft.paymentStatus === 'deja_paye' ||
        parsedDraft.paymentStatus === 'a_la_livraison'
          ? parsedDraft.paymentStatus
          : 'a_facturer';
      const safeItems = sanitizeItems(
        Array.isArray(parsedDraft.items) ? parsedDraft.items : [],
        catalogue,
        boxCatalogue
      );

      setForm({
        ...initialForm,
        customerName: parsedDraft.customerName || '',
        customerPhone: parsedDraft.customerPhone || '',
        companyName: parsedDraft.companyName || '',
        deliveryAddress: parsedDraft.deliveryAddress || '',
        billingAddress: parsedDraft.billingAddress || '',
        deliveryDate: parsedDraft.deliveryDate || initialForm.deliveryDate,
        storeId: safeStoreId,
        orderType: safeOrderType,
        paymentStatus: safePaymentStatus,
        conditioning: parsedDraft.conditioning || initialForm.conditioning,
        handledBy: parsedDraft.handledBy || '',
        deliveredBy: parsedDraft.deliveredBy || '',
        comments: parsedDraft.comments || '',
        items: safeItems.length ? safeItems : initialForm.items,
      });
      setEditingOrderId(parsedDraft.editingOrderId || null);
    } catch (error) {
      console.warn('Impossible de restaurer le brouillon de commande.', error);
      setForm(initialForm);
    }
  }, [adminLoading, catalogue, boxCatalogue, preferredStoreId, storeOptions]);

  useEffect(() => {
    if (!form) return;

    window.sessionStorage.setItem(
      ORDERS_DRAFT_STORAGE_KEY,
      JSON.stringify({ ...form, editingOrderId })
    );
  }, [editingOrderId, form]);

  const loadOrders = useCallback(async () => {
    try {
      setOrdersLoading(true);
      setOrdersError(null);
      const data = await fetchOrders({ role: user?.role, storeIds: user?.storeIds });
      setOrders(data);
    } catch (error) {
      console.error('Error while loading orders:', error);
      setOrdersError(
        error instanceof Error ? error.message : 'Impossible de charger les commandes depuis Supabase.'
      );
    } finally {
      setOrdersLoading(false);
      setOrdersReady(true);
    }
  }, [user?.role, user?.storeIds]);

  useEffect(() => {
    if (!adminLoading) {
      void loadOrders();
    }
  }, [adminLoading, loadOrders]);

  const handleFormChange = (field: keyof OrderFormState, value: string) => {
    setForm((prev) => (prev ? { ...prev, [field]: value } : prev));
  };

  const handleItemChange = (index: number, field: keyof OrderLineItem, value: string | number) => {
    setForm((prev) => {
      if (!prev) return prev;

      const items = [...prev.items];
      items[index] = { ...items[index], [field]: value } as OrderLineItem;

      return { ...prev, items };
    });
  };

  // One select lists varieties and boxes; box options are prefixed so both kinds of id stay distinct.
  const handleProductChange = (index: number, value: string) => {
    setForm((prev) => {
      if (!prev) return prev;
      const items = [...prev.items];
      const current = items[index];
      items[index] = value.startsWith('box:')
        ? { ...current, varietyId: '', boxId: value.slice(4), conditioning: BOX_CONDITIONING }
        : { ...current, varietyId: value, boxId: undefined, conditioning: current.boxId ? 'Boite 12' : current.conditioning };
      return { ...prev, items };
    });
  };

  const handleAddItem = () => {
    if (!form || !catalogue.length) return;

    setForm((prev) => {
      if (!prev) return prev;

      return {
        ...prev,
        items: [
          ...prev.items,
          {
            varietyId: catalogue[0].id,
            quantity: 6,
            conditioning: prev.conditioning || 'Boite 6',
          },
        ],
      };
    });
  };

  const handleRemoveItem = (index: number) => {
    setForm((prev) =>
      prev ? { ...prev, items: prev.items.filter((_, itemIndex) => itemIndex !== index) } : prev
    );
  };

  const validateForm = () => {
    const errors: string[] = [];

    if (!form) return ['Le formulaire ne peut pas être chargé.'];
    if (!form.storeId) errors.push('Sélectionnez un magasin.');
    if (!form.customerName.trim()) errors.push('Le nom du client est requis.');
    if (!form.customerPhone.trim()) errors.push('Le numéro de téléphone est requis.');
    if (!form.deliveryDate) errors.push('La date de livraison est requise.');
    if (!form.items.length) errors.push('Ajoutez au moins un produit.');
    if (form.items.some((item) => item.quantity <= 0)) {
      errors.push('Chaque ligne doit avoir une quantité positive.');
    }

    return errors;
  };

  const buildFormFromOrder = (order: Order): OrderFormState => ({
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    companyName: order.companyName || '',
    deliveryAddress: order.deliveryAddress || '',
    billingAddress: order.billingAddress || '',
    deliveryDate: order.deliveryDate,
    storeId: order.storeId,
    orderType: order.orderType,
    paymentStatus: order.paymentStatus,
    conditioning: order.conditioning || 'Boite 12',
    handledBy: order.handledBy || '',
    deliveredBy: order.deliveredBy || '',
    comments: order.comments || '',
    items: sanitizeItems(order.items, catalogue, boxCatalogue),
  });

  const resetForm = (storeId: string) => {
    setForm(buildInitialForm(storeId, catalogue));
    setEditingOrderId(null);
    setFormErrors([]);
    window.sessionStorage.removeItem(ORDERS_DRAFT_STORAGE_KEY);
  };
  
  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form || submitting) return;

    const errors = validateForm();
    setFormErrors(errors);
    setSuccessMessage('');

    if (errors.length) return;

    const store = storeOptions.find((item) => item.id === form.storeId);

    try {
      setSubmitting(true);

    const payload = {  
        storeId: form.storeId,
        storeName: store?.name,
        customerName: form.customerName,
        customerPhone: form.customerPhone,
        companyName: form.companyName || undefined,
        deliveryAddress: form.deliveryAddress || undefined,
        billingAddress: form.billingAddress || undefined,
        deliveryDate: form.deliveryDate,
        productionApproved: false,
        orderType: form.orderType,
        paymentStatus: form.paymentStatus,
        handledBy: form.handledBy || user?.fullName || user?.email || '',
        deliveredBy: form.deliveredBy || undefined,
        conditioning: form.conditioning,
        comments: form.comments || undefined,
        items: form.items,
      };

    if (editingOrderId) {
        const updatedOrder = await updateOrder({
          orderId: editingOrderId,
          ...payload,
          productionApproved: false,
        });

        setOrders((prev) => prev.map((order) => (order.id === editingOrderId ? updatedOrder : order)));
        resetForm(updatedOrder.storeId);
        setSuccessMessage('Commande modifiée avec succès.');
      } else {
        const savedOrder = await createOrder(payload);
        setOrders((prev) => [savedOrder, ...prev]);
        resetForm(savedOrder.storeId);
        setSuccessMessage(
          'Commande enregistrée. Un admin doit encore fixer puis valider la date de production.'
        );
      }  
    } catch (error) {
      console.error('Error while creating order:', error);
      setFormErrors([
        error instanceof Error
          ? error.message
          : "Impossible d'enregistrer la commande dans Supabase.",
      ]);
    } finally {
      setSubmitting(false);
    }
  };

  const handleProductionFieldChange = (orderId: string, value: string) => {
    setOrders((prev) =>
      prev.map((order) => (order.id === orderId ? { ...order, productionDate: value } : order))
    );
  };

  const canDeleteOrder = (order: Order) =>
    canManageOrders ||
    (!!isStoreUser &&
      !order.productionApproved &&
      !!user?.storeIds?.includes(order.storeId));

  const canEditOrder = (order: Order) =>
    canManageOrders ||
    (!!isStoreUser &&
      !order.productionApproved &&
      !!user?.storeIds?.includes(order.storeId));

  const handleDuplicateOrder = (order: Order) => {
    setForm(buildFormFromOrder(order));
    setEditingOrderId(null);
    setFormErrors([]);
    setSuccessMessage('Commande dupliquée dans le formulaire. Vous pouvez ajuster puis enregistrer.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleEditOrder = (order: Order) => {
    setForm(buildFormFromOrder(order));
    setEditingOrderId(order.id);
    setFormErrors([]);
    setSuccessMessage('Mode modification activé.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCancelEdition = () => {
    if (!form) return;
    resetForm(form.storeId);
    setSuccessMessage('Modification annulée.');
  };
  
  const saveAdminDate = async (orderId: string) => {
    const order = orders.find((item) => item.id === orderId);

    if (!order?.productionDate) {
      setOrdersError('La date de production admin est requise.');
      return;
    }

    try {
      setSavingOrderId(orderId);
      setOrdersError(null);

      const updated = await updateOrderProduction(
        orderId,
        order.productionDate,
        order.productionApproved
      );

      setOrders((prev) => prev.map((item) => (item.id === orderId ? updated : item)));
      setSuccessMessage('Date de production enregistrée.');
    } catch (error) {
      console.error('Error while saving order date:', error);
      setOrdersError(
        error instanceof Error
          ? error.message
          : "Impossible d'enregistrer la date de production."
      );
    } finally {
      setSavingOrderId(null);
    }
  };

  const approveOrder = async (orderId: string) => {
    const order = orders.find((item) => item.id === orderId);

    if (!order?.productionDate) {
      setOrdersError('La date de production admin est requise avant validation.');
      return;
    }

    try {
      setSavingOrderId(orderId);
      setOrdersError(null);

      const updated = await updateOrderProduction(orderId, order.productionDate, true);

      setOrders((prev) => prev.map((item) => (item.id === orderId ? updated : item)));
      setSuccessMessage(
        'Commande validée. Elle doit maintenant apparaître dans le plan du bon magasin.'
      );
    } catch (error) {
      console.error('Error while approving order:', error);
      setOrdersError(
        error instanceof Error ? error.message : 'Impossible de valider la commande.'
      );
    } finally {
      setSavingOrderId(null);
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    const order = orders.find((item) => item.id === orderId);
    if (!order) return;

    const confirmed = window.confirm(
      `Supprimer la commande de ${order.customerName} pour ${
        order.storeName || order.storeId
      } ?`
    );

    if (!confirmed) return;

    try {
      setSavingOrderId(orderId);
      setOrdersError(null);
      setSuccessMessage('');

      await deleteOrder(orderId);

      setOrders((prev) => prev.filter((item) => item.id !== orderId));
      setSuccessMessage('Commande supprimée.');
    } catch (error) {
      console.error('Error while deleting order:', error);
      setOrdersError(
        error instanceof Error ? error.message : 'Impossible de supprimer la commande.'
      );
    } finally {
      setSavingOrderId(null);
    }
  };

  const isFormReady = !!form && catalogue.length > 0 && storeOptions.length > 0;

  // The catalogue and order history define the page's initial metrics and form.
  // Keep one layout-faithful placeholder until both are ready instead of
  // revealing a partial page and then showing a second loader below it.
  if (adminLoading || !ordersReady) {
    return <ContentSkeleton variant="form" label="Préparation des commandes…" />;
  }

  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Commandes clients" title="Préparer une commande" description="Composez la demande magasin, vérifiez les coordonnées de livraison et transmettez-la à la production." icon={ShoppingCart} meta={<div className="px-3 py-2 bg-blue-50 text-blue-700 rounded-lg border border-blue-100 text-sm">
            Validation admin obligatoire avant apparition dans le plan
          </div>} />
      <MetricStrip items={[{ label: 'Commandes', value: orders.length, detail: 'dans l’historique' }, { label: 'À valider', value: orders.filter(order => !order.productionValidated).length, detail: 'validation production', tone: 'amber' }, { label: 'Prêtes', value: orders.filter(order => order.productionValidated).length, detail: 'prises en charge', tone: 'green' }]} />
      {ordersLoading && <span className="sr-only" role="status">Actualisation des commandes…</span>}
      <div className="bg-white shadow rounded-lg p-6 border border-gray-100">

        {adminError && (
          <div className="rounded-md bg-red-50 p-4 mb-4 text-sm text-red-700">
            <div className="flex items-center gap-2">
              <span className="font-semibold">Erreur :</span>
              <span>{adminError}</span>
              <button
                type="button"
                onClick={refresh}
                className="ml-auto text-xs underline"
              >
                Réessayer
              </button>
            </div>
          </div>
        )}

        {!isFormReady && (
          <div className="rounded-md bg-yellow-50 p-4 text-sm text-yellow-800">
            Catalogue ou magasins indisponibles pour ce compte.
          </div>
        )}

        {isFormReady && form && (
          <form onSubmit={handleSubmit} className="space-y-6">
            {editingOrderId && (
              <div className="rounded-md border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
                Modification en cours. Les changements seront appliqués à la commande existante.
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Magasin demandeur
                  </label>
                  <select
                    value={form.storeId}
                    onChange={(event) => handleFormChange('storeId', event.target.value)}
                    disabled={isStoreUser && storeOptions.length === 1}
                    className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green disabled:bg-gray-100"
                  >
                    {storeOptions.map((store) => (
                      <option key={store.id} value={store.id}>
                        {store.name} - {store.location}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <input
                    type="text"
                    value={form.customerName}
                    onChange={(event) => handleFormChange('customerName', event.target.value)}
                    className="rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                    placeholder="Nom du client"
                  />
                  <input
                    type="tel"
                    value={form.customerPhone}
                    onChange={(event) => handleFormChange('customerPhone', event.target.value)}
                    className="rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                    placeholder="Téléphone"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <select
                    value={form.orderType}
                    onChange={(event) =>
                      handleFormChange('orderType', event.target.value as OrderType)
                    }
                    className="rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                  >
                    {Object.entries(orderTypeLabels).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={form.paymentStatus}
                    onChange={(event) =>
                      handleFormChange(
                        'paymentStatus',
                        event.target.value as OrderPaymentStatus
                      )
                    }
                    className="rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                  >
                    {Object.entries(paymentStatusLabels).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                {form.orderType === 'b2b' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <input
                      type="text"
                      value={form.companyName}
                      onChange={(event) => handleFormChange('companyName', event.target.value)}
                      className="rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                      placeholder="Société"
                    />
                    <input
                      type="text"
                      value={form.billingAddress}
                      onChange={(event) => handleFormChange('billingAddress', event.target.value)}
                      className="rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                      placeholder="Adresse de facturation"
                    />
                    <input
                      type="text"
                      value={form.deliveryAddress}
                      onChange={(event) => handleFormChange('deliveryAddress', event.target.value)}
                      className="sm:col-span-2 rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                      placeholder="Adresse de livraison"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700">
                    Date de livraison
                  </label>
                  <input
                    type="date"
                    value={form.deliveryDate}
                    onChange={(event) => handleFormChange('deliveryDate', event.target.value)}
                    className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                  />
                </div>

                <p className="text-xs text-gray-500">
                  La date de production reste réservée à la validation admin.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700">
                      Conditionnement
                    </label>
                    <select
                      value={form.conditioning}
                      onChange={(event) => handleFormChange('conditioning', event.target.value)}
                      className="mt-1 w-full rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                    >
                      {conditioningOptions.map((option) => (
                        <option key={option} value={option}>
                          {formatConditioningLabel(option)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700">
                      Commentaire
                    </label>
                    <input
                      type="text"
                      value={form.comments}
                      onChange={(event) => handleFormChange('comments', event.target.value)}
                      className="mt-1 w-full rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                      placeholder="Commentaire"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block text-sm font-medium text-gray-700">
                    Commande saisie par
                    <input
                      type="text"
                      value={form.handledBy}
                      onChange={(event) => handleFormChange('handledBy', event.target.value)}
                      className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                      placeholder="Nom de la personne"
                    />
                  </label>
                  <label className="block text-sm font-medium text-gray-700">
                    Livraison effectuée par
                    <input
                      type="text"
                      value={form.deliveredBy}
                      onChange={(event) => handleFormChange('deliveredBy', event.target.value)}
                      className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                      placeholder="Nom du livreur"
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">
                    Variétés commandées
                  </h2>
                  <p className="text-sm text-gray-600">
                    Sélection depuis le catalogue actif.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleAddItem}
                  className="px-4 py-2 text-sm font-medium rounded-md text-white bg-krispy-green hover:bg-krispy-green-dark"
                >
                  Ajouter une ligne
                </button>
              </div>

              {form.items.map((item, index) => (
                <div
                  key={`${item.varietyId}-${index}`}
                  className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end bg-gray-50 border border-gray-100 rounded-lg p-4"
                >
                  <div className="md:col-span-5">
                    <label className="block text-sm font-medium text-gray-700">
                      Produit
                    </label>
                    <select
                      value={item.boxId ? `box:${item.boxId}` : item.varietyId}
                      onChange={(event) => handleProductChange(index, event.target.value)}
                      className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                    >
                      <optgroup label="Doughnuts">
                        {catalogue.map((variety) => (
                          <option key={variety.id} value={variety.id}>
                            {variety.name}
                          </option>
                        ))}
                      </optgroup>
                      {boxCatalogue.length > 0 && (
                        <optgroup label="Boîtes">
                          {boxCatalogue.map((box) => (
                            <option key={box.id} value={`box:${box.id}`}>
                              {box.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  </div>

                  <div className="md:col-span-3">
                    <label className="block text-sm font-medium text-gray-700">
                      Quantité
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={item.quantity}
                      onChange={(event) =>
                        handleItemChange(index, 'quantity', Number(event.target.value))
                      }
                      className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                    />
                  </div>

                  <div className="md:col-span-3">
                    <label className="block text-sm font-medium text-gray-700">
                      Conditionnement
                    </label>
                    {item.boxId ? (
                      <p className="mt-1 px-3 py-2 text-sm text-gray-500">Boîte prête (nombre de boîtes)</p>
                    ) : (
                    <select
                      value={item.conditioning}
                      onChange={(event) =>
                        handleItemChange(index, 'conditioning', event.target.value)
                      }
                      className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                    >
                      {conditioningOptions.map((option) => (
                        <option key={option} value={option}>
                          {formatConditioningLabel(option)}
                        </option>
                      ))}
                    </select>
                    )}
                  </div>

                  <div className="md:col-span-1 flex justify-end">
                    {form.items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(index)}
                        className="text-red-600 text-sm"
                      >
                        Supprimer
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {formErrors.length > 0 && (
              <div className="rounded-md bg-red-50 p-4 text-sm text-red-700">
                <ul className="list-disc list-inside space-y-1">
                  {formErrors.map((error) => (
                    <li key={error}>{error}</li>
                  ))}
                </ul>
              </div>
            )}

            {successMessage && (
              <div className="rounded-md bg-green-50 p-4 text-sm text-green-700">
                {successMessage}
              </div>
            )}

            <div className="flex justify-end">
              {editingOrderId && (
                <button
                  type="button"
                  onClick={handleCancelEdition}
                  className="mr-3 px-6 py-3 text-sm font-semibold rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50"
                >
                  Annuler la modification
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-3 text-sm font-semibold rounded-md text-white bg-krispy-green hover:bg-krispy-green-dark disabled:opacity-60"
              >
                {submitting
                  ? 'Enregistrement...'
                  : editingOrderId
                    ? 'Enregistrer les modifications'
                    : 'Enregistrer la commande'}
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="bg-white shadow rounded-lg p-6 border border-gray-100">
        <div className="mb-4">
          <h2 className="text-xl font-semibold text-gray-900">Commandes</h2>
          <p className="text-sm text-gray-600">
            Les magasins ne voient que leurs propres commandes.
          </p>
        </div>

        {ordersError && (
          <div className="rounded-md bg-red-50 p-4 mb-4 text-sm text-red-700">
            {ordersError}
          </div>
        )}

        {orders.length === 0 && (
          <div className="text-sm text-gray-600">Aucune commande pour le moment.</div>
        )}

        {orders.length > 0 && (
          <div className="overflow-hidden md:overflow-x-auto">
            <table className="responsive-table min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Commande
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Magasin
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Livraison
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Paiement
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Production
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Articles
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody className="bg-white divide-y divide-gray-200">
                {orders.map((order) => {
                  const isSavingThisOrder = savingOrderId === order.id;

                  return (
                    <tr key={order.id}>
                      <td data-label="Commande" className="px-4 py-4 text-sm text-gray-900">
                        <div className="font-semibold">{order.customerName}</div>
                        <div className="text-gray-600">{orderTypeLabels[order.orderType]}</div>
                        <div className="mt-1 text-xs text-gray-600">
                          Saisie par : <span className="font-medium text-gray-800">{order.handledBy || 'Non renseigné'}</span>
                        </div>
                      </td>

                      <td data-label="Magasin" className="px-4 py-4 text-sm text-gray-900">
                        <div className="font-semibold">
                          {order.storeName || 'Magasin inconnu'}
                        </div>
                      </td>

                      <td data-label="Livraison" className="px-4 py-4 text-sm text-gray-900">
                        <div>Livraison : {order.deliveryDate}</div>

                        {canManageOrders && (
                          <div className="mt-2 space-y-2">
                            <div className="text-xs text-gray-500">
                              Date de production admin
                            </div>

                            {order.productionApproved && (
                              <div className="text-sm text-gray-700">
                                {order.productionDate}
                              </div>
                            )}

                            {!order.productionApproved && (
                              <div className="space-y-2">
                                <input
                                  type="date"
                                  value={order.productionDate || ''}
                                  onChange={(event) =>
                                    handleProductionFieldChange(order.id, event.target.value)
                                  }
                                  className="rounded-md border-gray-300 shadow-sm focus:border-krispy-green focus:ring-krispy-green"
                                />
                                <button
                                  type="button"
                                  onClick={() => saveAdminDate(order.id)}
                                  disabled={isSavingThisOrder}
                                  className="inline-flex items-center px-3 py-1 text-xs font-medium rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                                >
                                  {isSavingThisOrder
                                    ? 'Enregistrement...'
                                    : 'Enregistrer la date'}
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td data-label="Paiement" className="px-4 py-4 text-sm text-gray-900">
                        <span className="inline-flex rounded-full px-3 py-1 text-xs font-medium bg-amber-50 text-amber-700 border border-amber-200">
                          {paymentStatusLabels[order.paymentStatus]}
                        </span>
                      </td>

                      <td data-label="Production" className="px-4 py-4 text-sm text-gray-900">
                        <span
                          className={`inline-flex rounded-full px-3 py-1 text-xs font-medium border ${
                            order.productionApproved
                              ? 'bg-green-50 text-green-700 border-green-200'
                              : 'bg-gray-100 text-gray-700 border-gray-200'
                          }`}
                        >
                          {order.productionApproved
                            ? 'Validée par admin'
                            : 'En attente de validation'}
                        </span>
                      </td>

                      <td data-label="Articles" className="px-4 py-4 text-sm text-gray-900">
                        <ul className="space-y-1">
                          {order.items.map((item, itemIndex) => {
                            return (
                              <li
                                key={`${order.id}-${item.boxId || item.varietyId}-${itemIndex}`}
                                className="flex flex-col"
                              >
                                <span className="font-medium">
                                  {productLabel(item)}
                                </span>
                                <span className="text-gray-600 text-xs">
                                  {item.boxId ? `${item.quantity} boîte(s)` : `${item.quantity} x ${formatConditioningLabel(item.conditioning)}`}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </td>

                      <td data-label="Actions" className="px-4 py-4 text-right text-sm">
                        <div className="flex flex-col gap-2 items-stretch md:items-end">
                          {!canManageOrders && (
                            <span className="text-gray-500 text-xs">
                              Validation réservée à l'admin
                            </span>
                          )}

                          {canManageOrders && order.productionApproved && (
                            <span className="text-green-700 text-xs font-medium md:text-right">
                              Validation terminée
                            </span>
                          )}

                          {canManageOrders && !order.productionApproved && (
                            <button
                              type="button"
                              onClick={() => approveOrder(order.id)}
                              disabled={isSavingThisOrder}
                              className="inline-flex items-center px-3 py-2 text-xs font-medium rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                            >
                              {isSavingThisOrder
                                ? 'Validation...'
                                : 'Valider et ajouter au plan'}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleDuplicateOrder(order)}
                            className="inline-flex items-center px-3 py-2 text-xs font-medium rounded-md border border-blue-200 text-blue-700 hover:bg-blue-50"
                          >
                            Dupliquer
                          </button>

                          {canEditOrder(order) && (
                            <button
                              type="button"
                              onClick={() => handleEditOrder(order)}
                              className="inline-flex items-center px-3 py-2 text-xs font-medium rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50"
                            >
                              Modifier
                            </button>
                          )}

                          {canDeleteOrder(order) && (
                            <button
                              type="button"
                              onClick={() => handleDeleteOrder(order.id)}
                              disabled={isSavingThisOrder}
                              className="inline-flex items-center px-3 py-2 text-xs font-medium rounded-md border border-red-200 text-red-700 hover:bg-red-50 disabled:opacity-60"
                            >
                              {isSavingThisOrder ? 'Suppression...' : 'Supprimer'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default OrdersPage;
