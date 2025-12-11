import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { initializeApp } from 'firebase/app';
import { 
    getAuth, 
    signInAnonymously, 
    signInWithCustomToken, 
    onAuthStateChanged,
} from 'firebase/auth';
import { 
    getFirestore, 
    collection, 
    doc, 
    onSnapshot, 
    addDoc, 
    updateDoc, 
    deleteDoc,
    query,
    serverTimestamp,
} from 'firebase/firestore';

// --- CONFIGURACIÓN Y UTILIDADES DE FIREBASE ---

// Variables globales provistas por el entorno de Canvas
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : null;
const initialAuthToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

// Roles de ejemplo para simular el login (ya que el LoginScreen no fue provisto)
const MOCK_USERS = {
    'admin': { username: 'admin', name: 'Admin Principal', role: 'admin' },
    'employee': { username: 'employee', name: 'Cajero A', role: 'employee' }
};

// Colección pública (para compartir el inventario entre usuarios)
const getProductCollectionPath = (currentAppId) => `/artifacts/${currentAppId}/public/data/products`;

// --- COMPONENTE PRODUCT LIST (HU-006: Enlistar y HU-008: Stock Crítico) ---

const ProductList = ({ products, deleteProduct, setEditingProduct, showDelete }) => {
    // Ordenar los productos por ID descendente
    const sortedProducts = useMemo(() => {
        // En Firestore no usamos ID numérico, sino el timestamp de creación para ordenar
        return products.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    }, [products]);

    return (
        <div className="overflow-x-auto shadow-lg rounded-xl border border-gray-100 mt-6">
            <table id="inventario" className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                    <tr>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">ID</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Nombre</th>
                        <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Categoría</th>
                        <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Precio ($)</th>
                        <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Stock</th>
                        <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Subtotal ($)</th>
                        <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider no-print">Acciones</th>
                    </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                    {sortedProducts.map(p => {
                        const subtotalProd = (p.price * p.stock) || 0;
                        const isCritical = p.stock <= 5 && p.stock > 0;
                        const isOut = p.stock <= 0;

                        return (
                            <tr 
                                key={p.id} 
                                className={`transition-all hover:bg-yellow-50/50 ${isCritical ? 'bg-yellow-100/50' : ''} ${isOut ? 'bg-red-100/50' : ''}`}
                            >
                                <td className="px-6 py-3 whitespace-nowrap text-sm font-medium text-gray-900">{p.id.substring(0, 8)}...</td>
                                <td className="px-6 py-3 whitespace-nowrap text-sm text-gray-800">
                                    {p.name}
                                    {isCritical && <span className="ml-2 text-xs font-bold text-yellow-700">(STOCK BAJO)</span>}
                                    {isOut && <span className="ml-2 text-xs font-bold text-red-700">(AGOTADO)</span>}
                                </td>
                                <td className="px-6 py-3 whitespace-nowrap text-sm text-gray-500">{p.category}</td>
                                <td className="px-6 py-3 whitespace-nowrap text-sm text-gray-500 text-right">${p.price?.toFixed(2)}</td>
                                <td className="px-6 py-3 whitespace-nowrap text-sm font-semibold text-right">{p.stock}</td>
                                <td className="px-6 py-3 whitespace-nowrap text-sm font-semibold text-right">${subtotalProd.toFixed(2)}</td>
                                <td className="px-6 py-3 whitespace-nowrap text-center text-sm font-medium space-x-2 no-print">
                                    <button 
                                        className="text-indigo-600 hover:text-indigo-900 text-xs font-medium" 
                                        onClick={() => setEditingProduct(p)}
                                    >
                                        Editar
                                    </button>
                                    {showDelete && (
                                        <button 
                                            className="text-red-600 hover:text-red-900 text-xs font-medium" 
                                            onClick={() => deleteProduct(p.id)}
                                        >
                                            Eliminar
                                        </button>
                                    )}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
};

// --- COMPONENTE PRODUCT FORM (HU-003: Registrar y HU-004: Actualizar) ---

const ProductForm = ({ addProduct, updateProduct, editingProduct, setEditingProduct }) => {
    const [productData, setProductData] = useState({ name: '', category: '', price: '', stock: '' });
    const [error, setError] = useState('');
    const isEditing = !!editingProduct && !!editingProduct.id; // Verifica si realmente se está editando

    useEffect(() => {
        if (isEditing) {
            setProductData({
                id: editingProduct.id,
                name: editingProduct.name || '',
                category: editingProduct.category || '',
                price: editingProduct.price,
                stock: editingProduct.stock
            });
        } else {
            setProductData({ name: '', category: '', price: '', stock: '' });
        }
        setError('');
    }, [editingProduct, isEditing]);

    const handleChange = (e) => {
        const { name, value } = e.target;
        setProductData(prev => ({ ...prev, [name]: value }));
        setError('');
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        
        // Validación (Cumpliendo con TC-ADD-002 y TC-UPD-002)
        const price = Number(productData.price);
        const stock = Number(productData.stock);

        if (!productData.name || !productData.category) {
            setError('El nombre y la categoría son obligatorios.');
            return;
        }
        if (isNaN(price) || price < 0) {
            setError('El Precio debe ser un número positivo.');
            return;
        }
        if (isNaN(stock) || stock < 0) {
            setError('El Stock debe ser un número positivo.');
            return;
        }

        if (isEditing) {
            updateProduct(productData);
        } else {
            addProduct(productData);
        }
        // No limpiar el formulario aquí, se hace en la función de callback después de la operación de Firestore exitosa.
    };

    return (
        <div className="bg-white p-6 rounded-xl shadow-md border border-indigo-100 mb-6">
            <h3 className="text-lg font-semibold text-gray-700 mb-4 form-title">{isEditing ? 'Editar Producto' : 'Registrar Nuevo Producto'}</h3>
            {error && <div className="bg-red-100 text-red-700 p-3 rounded-lg mb-4 font-medium form-error-message">{error}</div>}
            
            <form onSubmit={handleSubmit} className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <input 
                    id="nombre_producto" 
                    name="name" 
                    type="text" 
                    placeholder="Nombre del Producto" 
                    value={productData.name} 
                    onChange={handleChange} 
                    className="col-span-2 md:col-span-1 p-3 border border-gray-300 rounded-lg focus:ring-indigo-500 focus:border-indigo-500"
                />
                <input 
                    id="categoria" 
                    name="category" 
                    type="text" 
                    placeholder="Categoría" 
                    value={productData.category} 
                    onChange={handleChange} 
                    className="col-span-2 md:col-span-1 p-3 border border-gray-300 rounded-lg focus:ring-indigo-500 focus:border-indigo-500"
                />
                <input 
                    id="precio" 
                    name="price" 
                    type="number" 
                    placeholder="Precio" 
                    value={productData.price} 
                    onChange={handleChange} 
                    min="0"
                    step="0.01"
                    className="p-3 border border-gray-300 rounded-lg focus:ring-indigo-500 focus:border-indigo-500"
                />
                <input 
                    id="stock" 
                    name="stock" 
                    type="number" 
                    placeholder="Stock" 
                    value={productData.stock} 
                    onChange={handleChange} 
                    min="0"
                    step="1"
                    className="p-3 border border-gray-300 rounded-lg focus:ring-indigo-500 focus:border-indigo-500"
                />
                <div className="col-span-4 flex justify-end space-x-3 mt-2">
                    {isEditing && (
                        <button 
                            type="button" 
                            onClick={() => setEditingProduct(null)} 
                            className="px-4 py-2 bg-gray-500 text-white font-medium rounded-lg hover:bg-gray-600 transition"
                        >
                            Cancelar
                        </button>
                    )}
                    <button 
                        type="submit" 
                        className="px-4 py-2 bg-indigo-600 text-white font-medium rounded-lg hover:bg-indigo-700 transition"
                    >
                        {isEditing ? 'Guardar Cambios' : 'Registrar'}
                    </button>
                </div>
            </form>
        </div>
    );
};

// --- COMPONENTE PRINCIPAL DE LA APLICACIÓN (Dashboard) ---

function App() {
    // --- Configuración e Inicialización de Firebase (Ahora con useMemo para evitar errores) ---
    const firebaseServices = useMemo(() => {
        if (!firebaseConfig) {
            return { db: null, auth: null, error: "Configuración de Firebase no disponible." };
        }
        try {
            const app = initializeApp(firebaseConfig);
            const db = getFirestore(app);
            const auth = getAuth(app);
            return { db, auth, error: null };
        } catch (e) {
            console.error("Error initializing Firebase:", e);
            return { db: null, auth: null, error: `Error de inicialización de Firebase: ${e.message}` };
        }
    }, []);
    
    const { db, auth, error: initError } = firebaseServices;

    // Estado de Autenticación y Carga
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [authReady, setAuthReady] = useState(false);
    const [loginError, setLoginError] = useState(initError); // Usar el error de inicialización
    const [currentUserId, setCurrentUserId] = useState(null);

    // Estado del Inventario y UI
    const [products, setProducts] = useState([]);
    const [editingProduct, setEditingProduct] = useState(null);
    const [view, setView] = useState('list');
    const [searchTerm, setSearchTerm] = useState('');
    const [firestoreError, setFirestoreError] = useState(null);
    
    // --- 1. AUTENTICACIÓN Y SETUP DE FIREBASE ---
    useEffect(() => {
        if (!auth) {
            setLoading(false);
            setAuthReady(true);
            return;
        }

        const handleAuth = async () => {
            try {
                if (initialAuthToken) {
                    await signInWithCustomToken(auth, initialAuthToken);
                } else {
                    await signInAnonymously(auth);
                }
            } catch (error) {
                console.error("Firebase Auth Error:", error);
                setLoginError("Error de autenticación. Intente refrescar.");
            }
        };
        
        // Listener de estado de autenticación
        const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
            if (currentUser) {
                setCurrentUserId(currentUser.uid);
                // Usamos un mock de rol/nombre para simular el usuario logueado.
                setUser(MOCK_USERS['admin']); // Asignamos 'admin' por defecto para el demo
            } else {
                setCurrentUserId(null);
                setUser(null);
            }
            setLoading(false);
            setAuthReady(true);
        });

        handleAuth();
        return () => unsubscribe();
    }, [auth]); // Dependencia: auth

    // --- 2. FIREBASE: LISTENERS DE DATOS EN TIEMPO REAL ---
    useEffect(() => {
        if (!authReady || !currentUserId || !db) return;
        
        const productsColRef = collection(db, getProductCollectionPath(appId));
        const productsQuery = query(productsColRef);

        const unsubscribe = onSnapshot(productsQuery, (snapshot) => {
            const fetchedProducts = snapshot.docs.map(doc => {
                const data = doc.data();
                return {
                    id: doc.id,
                    ...data,
                    // Asegurar que price y stock sean números para los cálculos
                    price: Number(data.price) || 0,
                    stock: Number(data.stock) || 0,
                };
            });
            // Ordenar en el cliente (por timestamp de creación)
            setProducts(fetchedProducts.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)));
        }, (error) => {
            console.error("Error fetching products:", error);
            setFirestoreError("Error al cargar los datos del inventario en tiempo real.");
        });

        return () => unsubscribe();
    }, [authReady, currentUserId, db]); // Dependencias: db

    // --- 3. FIREBASE: OPERACIONES CRUD ---

    // AÑADIR PRODUCTO (HU-003)
    const addProduct = useCallback(async (product) => {
        if (!currentUserId || !db) return;
        const productsColRef = collection(db, getProductCollectionPath(appId));
        try {
            await addDoc(productsColRef, {
                name: product.name,
                category: product.category,
                price: Number(product.price),
                stock: Number(product.stock),
                createdAt: serverTimestamp(),
                createdBy: currentUserId
            });
            setEditingProduct(null); // Asegura que el formulario se cierre
        } catch (e) {
            console.error("Error adding product: ", e);
            setFirestoreError("No se pudo registrar el producto. Intente de nuevo.");
        }
    }, [currentUserId, db]);

    // ACTUALIZAR PRODUCTO (HU-004)
    const updateProduct = useCallback(async (updated) => {
        if (!currentUserId || !updated.id || !db) return;
        const productDocRef = doc(db, getProductCollectionPath(appId), updated.id);
        try {
            await updateDoc(productDocRef, {
                name: updated.name,
                category: updated.category,
                price: Number(updated.price),
                stock: Number(updated.stock),
                updatedAt: serverTimestamp(),
            });
            setEditingProduct(null);
        } catch (e) {
            console.error("Error updating product: ", e);
            setFirestoreError("No se pudo actualizar el producto. Intente de nuevo.");
        }
    }, [currentUserId, db]);

    // ELIMINAR PRODUCTO (HU-005)
    const deleteProduct = useCallback(async (id) => {
        if (!currentUserId || !db) return;

        // Utilizamos un modal de confirmación simple (para evitar el uso de window.confirm)
        if (!window.confirm("¿Está seguro de que desea eliminar este producto? Esta acción es irreversible.")) {
            return;
        }

        const productDocRef = doc(db, getProductCollectionPath(appId), id);
        try {
            await deleteDoc(productDocRef);
        } catch (e) {
            console.error("Error deleting product: ", e);
            setFirestoreError("No se pudo eliminar el producto. Intente de nuevo.");
        }
    }, [currentUserId, db]);

    // CERRAR SESIÓN (HU-002)
    const handleLogout = useCallback(() => {
        if (!auth) return;
        auth.signOut().then(() => {
            setUser(null);
            setCurrentUserId(null);
            console.log("Sesión cerrada.");
        }).catch(e => {
            console.error("Error signing out:", e);
        });
    }, [auth]);

    // --- 4. CÁLCULOS Y FILTROS (HU-009 y HU-010) ---

    // Filtrar Productos (HU-009)
    const filteredProducts = useMemo(() => {
        if (!searchTerm) {
            return products;
        }

        const lowerCaseTerm = searchTerm.toLowerCase();

        return products.filter(product => {
            return (
                product.name?.toLowerCase().includes(lowerCaseTerm) ||
                product.category?.toLowerCase().includes(lowerCaseTerm) ||
                String(product.id)?.toLowerCase().includes(lowerCaseTerm)
            );
        });
    }, [products, searchTerm]);

    // Cálculos de Totales (HU-010)
    const { subtotal, itbis, total } = useMemo(() => {
        const calculatedSubtotal = products.reduce((acc, p) => acc + (p.price * p.stock), 0);
        const calculatedItbis = calculatedSubtotal * 0.18;
        return {
            subtotal: calculatedSubtotal,
            itbis: calculatedItbis,
            total: calculatedSubtotal + calculatedItbis
        };
    }, [products]);

    // --- 5. LÓGICA DE ROLES Y RENDERIZADO ---
    
    // Si hay un error de inicialización de Firebase, mostrar el error inmediatamente
    if (loginError) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-red-50">
                <div className="text-xl font-medium text-red-800 p-6 rounded-lg border border-red-300">
                    Error Fatal de Conexión: {loginError}
                </div>
            </div>
        );
    }

    if (loading || !authReady) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-gray-50">
                <div className="text-xl font-medium text-indigo-600">Cargando aplicación y autenticando...</div>
            </div>
        );
    }
    

    // Permisos
    const isAdmin = user?.role === 'admin';
    const isEmployee = user?.role === 'employee';

    return (
        <div className="min-h-screen bg-gray-50 font-sans antialiased text-gray-800">
            <style jsx global>{`
                /* Estilos globales para impresión del reporte */
                @media print {
                    .no-print {
                        display: none !important;
                    }
                    .table-wrap {
                        margin-top: 0;
                        padding: 0;
                        box-shadow: none !important;
                        border: none !important;
                    }
                    .layout {
                        grid-template-columns: 1fr !important;
                    }
                }
            `}</style>

            <div className="topbar bg-indigo-700 text-white shadow-lg p-4 flex justify-between items-center no-print">
                <div className="flex items-center gap-4">
                    <div className="text-2xl font-extrabold tracking-tight">Papelería-APP</div>
                    <div className="w-96">
                        <input
                            id="search-input"
                            style={{ width: '100%' }}
                            className="p-2.5 rounded-lg border-2 border-indigo-500 text-gray-800 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                            placeholder="Buscar artículo por nombre, categoría o ID..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                </div>

                <div className="flex items-center gap-3 text-sm">
                    <div className="font-medium">
                        {user?.name} ({user?.role}) | ID: <span className='font-mono text-xs'>{currentUserId}</span>
                    </div>
                    <button className="px-3 py-1.5 bg-indigo-500 hover:bg-indigo-400 rounded-lg transition" onClick={handleLogout}>
                        Cerrar Sesión (HU-002)
                    </button>
                </div>
            </div>

            <div className="layout grid grid-cols-1 md:grid-cols-[250px_1fr] h-full">
                <aside className="sidebar bg-white p-6 shadow-xl space-y-4 no-print border-r border-gray-100">
                    <h3 className="text-lg font-bold text-gray-700 mb-4">Menú Principal</h3>
                    <div className={`menu-item p-3 rounded-lg cursor-pointer transition ${view === 'list' ? 'bg-indigo-100 text-indigo-700 font-semibold' : 'hover:bg-gray-100'}`} onClick={() => { setView('list'); setEditingProduct(null); }}>
                        <i className="lucide-package mr-2"></i> Inventario (CRUD)
                    </div>
                    <div className={`menu-item p-3 rounded-lg cursor-pointer transition ${view === 'report' ? 'bg-indigo-100 text-indigo-700 font-semibold' : 'hover:bg-gray-100'}`} onClick={() => { setView('report'); setEditingProduct(null); }}>
                        <i className="lucide-file-text mr-2"></i> Reporte General
                    </div>
                    <div className="pt-4 border-t border-gray-100 mt-4">
                        <div className="text-xs text-gray-500">App ID:</div>
                        <div className="text-sm font-mono break-all">{appId}</div>
                    </div>
                </aside>

                <main className="content p-6">
                    <div className="cuadro p-6 bg-white rounded-xl shadow-2xl min-h-[80vh]">
                        <div className="flex justify-between items-center mb-6">
                            <h2 className="text-3xl font-bold text-gray-800">
                                {view === 'list' ? 'Gestión de Productos' : 'Reporte de Inventario'}
                            </h2>
                            <div className='flex items-center gap-4 no-print'>
                                <span className="text-sm text-gray-600">
                                    Items: <b>{filteredProducts.length}</b>
                                </span>
                                {view === 'report' ? (
                                    <button 
                                        className="btn bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-semibold transition shadow-md" 
                                        onClick={() => window.print()}
                                    >
                                        <i className="lucide-printer mr-2"></i> Imprimir Reporte
                                    </button>
                                ) : (
                                    <button 
                                        className="btn bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg font-semibold transition shadow-md" 
                                        onClick={() => setEditingProduct({})}
                                    >
                                        + Agregar Producto
                                    </button>
                                )}
                            </div>
                        </div>

                        {firestoreError && (
                            <div className="bg-red-500 text-white p-4 rounded-lg mb-4 font-medium">
                                ¡Error de Base de Datos! {firestoreError}
                            </div>
                        )}

                        {/* VISTA DE LISTA (GESTIÓN) */}
                        {view === 'list' && (
                            <>
                                {(isEmployee || isAdmin) && (
                                    <ProductForm
                                        addProduct={addProduct}
                                        updateProduct={updateProduct}
                                        editingProduct={editingProduct}
                                        setEditingProduct={setEditingProduct}
                                    />
                                )}

                                <ProductList
                                    products={filteredProducts}
                                    deleteProduct={isAdmin ? deleteProduct : () => {}} // Solo el admin puede eliminar
                                    setEditingProduct={(p) => {
                                        // Solo permite editar si tiene permiso
                                        if (isEmployee || isAdmin) setEditingProduct(p);
                                    }}
                                    showDelete={isAdmin}
                                />
                                
                                <div className="mt-8 pt-4 border-t border-gray-200 flex justify-end">
                                    <div className="text-right p-4 bg-gray-50 rounded-lg shadow-inner">
                                        <div className="text-sm text-gray-600">Subtotal (sin ITBIS): <b>${subtotal.toFixed(2)}</b></div>
                                        <div className="text-sm text-gray-600">ITBIS (18%): <b>${itbis.toFixed(2)}</b></div>
                                        <div className="text-2xl font-extrabold text-indigo-700 mt-2">TOTAL INVENTARIO: <b>${total.toFixed(2)}</b></div>
                                    </div>
                                </div>
                            </>
                        )}

                        {/* VISTA DE REPORTE (Imagen 146) */}
                        {view === 'report' && (
                            <div className="report-view">
                                <h3 className="text-lg font-semibold mb-4 text-gray-700">Resumen Detallado del Inventario</h3>
                                <div className="table-wrap">
                                    <table className="min-w-full divide-y divide-gray-200 border border-gray-200 rounded-lg overflow-hidden">
                                        <thead className="bg-indigo-50">
                                            <tr>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-indigo-600 uppercase tracking-wider">ID</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-indigo-600 uppercase tracking-wider">ARTÍCULO</th>
                                                <th className="px-6 py-3 text-left text-xs font-medium text-indigo-600 uppercase tracking-wider">CATEGORÍA</th>
                                                <th className="px-6 py-3 text-right text-xs font-medium text-indigo-600 uppercase tracking-wider">PRECIO</th>
                                                <th className="px-6 py-3 text-right text-xs font-medium text-indigo-600 uppercase tracking-wider">CANTIDAD (STOCK)</th>
                                                <th className="px-6 py-3 text-right text-xs font-medium text-indigo-600 uppercase tracking-wider">VALOR TOTAL</th>
                                            </tr>
                                        </thead>
                                        <tbody className="bg-white divide-y divide-gray-100">
                                            {products.map(p => (
                                                <tr key={p.id}>
                                                    <td className="px-6 py-3 whitespace-nowrap text-sm font-medium text-gray-900">{p.id.substring(0, 8)}...</td>
                                                    <td className="px-6 py-3 whitespace-nowrap text-sm text-gray-800">{p.name}</td>
                                                    <td className="px-6 py-3 whitespace-nowrap text-sm text-gray-500">{p.category}</td>
                                                    <td className="px-6 py-3 whitespace-nowrap text-sm text-gray-500 text-right">${p.price?.toFixed(2)}</td>
                                                    <td className="px-6 py-3 whitespace-nowrap text-sm font-semibold text-right">{p.stock} Unidades</td>
                                                    <td className="px-6 py-3 whitespace-nowrap text-sm font-bold text-right">${(p.price * p.stock).toFixed(2)}</td>
                                                </tr>
                                            ))}
                                            {/* Fila de Totales */}
                                            <tr>
                                                <td colSpan="5" className="px-6 py-3 text-right text-base font-bold text-gray-900 bg-gray-50">VALOR BRUTO TOTAL:</td>
                                                <td className="px-6 py-3 text-right text-base font-extrabold text-indigo-700 bg-gray-50">${subtotal.toFixed(2)}</td>
                                            </tr>
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </div>
                </main>
            </div>
        </div>
    );
}

export default App;