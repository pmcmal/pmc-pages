"use client";

import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ShoppingCart, X } from 'lucide-react';
import { toast } from "sonner";
import { useProjectPageTitle } from "@/hooks/use-page-title";

interface Product {
    id: string;
    name: string;
    description: string;
    price: number;
    unit: string;
    tags: string[];
}

interface CartItem extends Product {
    quantity: number;
}

const products: Product[] = [
    {
        id: 'p1',
        name: 'Druk 3D',
        description: 'Profesjonalny wydruk w technologii FDM/SLA. Wysoka precyzja i wytrzymałość materiałów technicznych.',
        price: 150.00,
        unit: 'Projekt',
        tags: ['FDM', 'SLA']
    },
    {
        id: 'p2',
        name: 'Projekt CNC',
        description: 'Kompleksowe projektowanie i frezowanie elementów. Aluminium, stal, tworzywa sztuczne.',
        price: 350.00,
        unit: 'Godzina',
        tags: ['Precyzja', 'Metal']
    },
    {
        id: 'p3',
        name: 'Strona WWW',
        description: 'Nowoczesna strona internetowa typu Landing Page lub SPA. Responsywny design i optymalizacja SEO.',
        price: 1200.00,
        unit: 'Usługa',
        tags: ['Web', 'Design']
    },
    {
        id: 'p4',
        name: 'Konsultacja IT',
        description: 'Analiza potrzeb i dobór technologii dla Twojego projektu. Wparcie techniczne i merytoryczne.',
        price: 200.00,
        unit: 'Godzina',
        tags: ['Support']
    }
];

const PortfolioStore = () => {
  useProjectPageTitle("store");
    const [cart, setCart] = useState<CartItem[]>([]);
    const [isCartOpen, setIsCartOpen] = useState(false);
    const [isAnimating, setIsAnimating] = useState(false);

    const totalItems = cart.reduce((sum, item) => sum + item.quantity, 0);
    const totalValue = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);

    const openCart = useCallback(() => {
        setIsCartOpen(true);
        setIsAnimating(true);
    }, []);

    const closeCart = useCallback(() => {
        setIsAnimating(false);
        setTimeout(() => {
            setIsCartOpen(false);
        }, 300); // Match CSS transition duration
    }, []);

    const addToCart = (productId: string) => {
        const product = products.find(p => p.id === productId);
        if (!product) return;

        setCart(prevCart => {
            const existingItem = prevCart.find(item => item.id === productId);
            if (existingItem) {
                return prevCart.map(item =>
                    item.id === productId ? { ...item, quantity: item.quantity + 1 } : item
                );
            } else {
                return [...prevCart, { ...product, quantity: 1 }];
            }
        });
        toast.success(`Dodano ${product.name} do koszyka.`);
        openCart();
    };

    const updateQuantity = (productId: string, change: number) => {
        setCart(prevCart => {
            const newCart = prevCart.map(item =>
                item.id === productId ? { ...item, quantity: item.quantity + change } : item
            ).filter(item => item.quantity > 0);
            return newCart;
        });
    };

    const handleCheckout = () => {
        if (cart.length === 0) return;
        
        const checkoutToastId = toast.loading("PRZETWARZANIE ZAMÓWIENIA...");

        setTimeout(() => {
            toast.dismiss(checkoutToastId);
            toast.success('Zamówienie przyjęte. Dziękujemy za skorzystanie z usług PMC.');
            setCart([]);
            closeCart();
        }, 1500);
    };

    // Ensure body uses Courier Prime font
    useEffect(() => {
        // Ustawienie klasy font-mono na body jest obsługiwane przez Tailwind config,
        // ale dodajemy klasę na główny div komponentu dla pewności.
        // Usuwamy bezpośrednią manipulację DOM, aby była zgodna z React.
    }, []);

    const renderProducts = () => {
        return products.map(product => (
            <div key={product.id} className="group bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl p-5 flex flex-col hover:shadow-lg hover:border-gray-300 dark:hover:border-gray-700 transition-all duration-200">
                <div className="flex items-start justify-between mb-3">
                    <div className="flex gap-1.5 flex-wrap">
                        {product.tags.map(tag => (
                            <span key={tag} className="text-[10px] font-semibold uppercase tracking-wider bg-primary/10 text-primary px-2 py-0.5 rounded-full">{tag}</span>
                        ))}
                    </div>
                    <span className="text-xs text-gray-400 dark:text-gray-500">{product.unit}</span>
                </div>

                <div className="w-full h-28 bg-gray-50 dark:bg-gray-800 rounded-lg mb-4 flex items-center justify-center overflow-hidden">
                    <span className="text-3xl font-bold text-gray-200 dark:text-gray-700 select-none group-hover:scale-110 transition-transform duration-300">
                        {product.name.slice(0, 2).toUpperCase()}
                    </span>
                </div>

                <h3 className="text-base font-semibold mb-1">{product.name}</h3>
                <p className="text-gray-500 dark:text-gray-400 text-sm mb-5 flex-grow leading-relaxed">{product.description}</p>

                <div className="flex items-center justify-between mt-auto pt-4 border-t border-gray-100 dark:border-gray-800">
                    <span className="text-lg font-bold">{product.price.toFixed(2)} €</span>
                    <Button
                        onClick={() => addToCart(product.id)}
                        size="sm"
                        className="gap-1.5"
                    >
                        <ShoppingCart className="w-3.5 h-3.5" /> Dodaj
                    </Button>
                </div>
            </div>
        ));
    };

    const renderCartItems = () => {
        if (cart.length === 0) {
            return (
                <div className="text-center text-gray-400 dark:text-gray-600 py-10 select-none">
                    <ShoppingCart className="w-10 h-10 mx-auto mb-3 opacity-30" />
                    <p className="font-medium text-gray-500 dark:text-gray-400">Koszyk jest pusty</p>
                    <p className="text-xs mt-1">Dodaj usługi z listy powyżej.</p>
                </div>
            );
        }

        return cart.map(item => (
            <div key={item.id} className="flex gap-3 p-3 rounded-lg border border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50">
                <div className="w-12 h-12 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                    <span className="text-sm font-bold text-primary">{item.name.slice(0,2).toUpperCase()}</span>
                </div>
                <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-start gap-2 mb-1">
                        <h4 className="font-medium text-sm truncate">{item.name}</h4>
                        <span className="text-sm font-semibold shrink-0">{(item.price * item.quantity).toFixed(2)} €</span>
                    </div>
                    <div className="flex items-center gap-2 mt-2">
                        <div className="flex items-center rounded-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
                            <button onClick={() => updateQuantity(item.id, -1)} className="px-2.5 py-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors text-sm">−</button>
                            <span className="px-2 text-sm font-medium min-w-[1.5rem] text-center">{item.quantity}</span>
                            <button onClick={() => updateQuantity(item.id, 1)} className="px-2.5 py-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors text-sm">+</button>
                        </div>
                        <button onClick={() => updateQuantity(item.id, -item.quantity)} className="text-xs text-red-400 hover:text-red-600 ml-auto transition-colors">Usuń</button>
                    </div>
                </div>
            </div>
        ));
    };

    return (
        <div className="min-h-screen bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 flex flex-col">

            {/* Navbar */}
            <nav className="border-b border-gray-200 dark:border-gray-800 bg-white/80 dark:bg-gray-900/80 backdrop-blur-md sticky top-0 z-50">
                <div className="container mx-auto max-w-6xl px-4 py-3 flex justify-between items-center">
                    <Link to="/" className="flex items-center gap-2 hover:opacity-80 transition-opacity">
                        <div className="w-7 h-7 rounded-lg bg-primary flex items-center justify-center">
                            <span className="text-primary-foreground text-xs font-bold">P</span>
                        </div>
                        <span className="font-semibold text-sm">PMC Services</span>
                    </Link>
                    <button
                        onClick={openCart}
                        className="flex items-center gap-2 px-4 py-2 rounded-full border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors text-sm font-medium"
                    >
                        <ShoppingCart className="w-4 h-4" />
                        <span>Koszyk</span>
                        {totalItems > 0 && (
                            <span className="bg-primary text-primary-foreground text-xs font-bold px-1.5 py-0.5 rounded-full min-w-[1.25rem] text-center">
                                {totalItems}
                            </span>
                        )}
                    </button>
                </div>
            </nav>

            {/* Hero */}
            <header className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800">
                <div className="container mx-auto max-w-6xl px-4 py-14 text-center">
                    <span className="inline-block text-xs font-semibold uppercase tracking-widest text-primary mb-4 px-3 py-1 rounded-full bg-primary/10">Demo portfolio</span>
                    <h2 className="text-3xl sm:text-5xl font-bold mb-4 tracking-tight">Engineering &amp; Design</h2>
                    <p className="text-gray-500 dark:text-gray-400 max-w-xl mx-auto text-base">
                        Przykładowy sklep do portfolio — usługi technologiczne i cyfrowe na zamówienie.
                    </p>
                </div>
            </header>

            {/* Products Grid */}
            <main className="container mx-auto max-w-6xl px-4 py-12 flex-grow">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                    {renderProducts()}
                </div>
            </main>

            {/* Footer */}
            <footer className="border-t border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 py-8 mt-auto">
                <div className="container mx-auto max-w-6xl px-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-gray-400">
                    <span>PMC Services — przykład portfolio</span>
                    <div className="flex gap-4">
                        <Link to="/" className="hover:text-gray-900 dark:hover:text-gray-100 transition-colors">← Strona główna</Link>
                    </div>
                </div>
            </footer>

            {/* Cart Drawer */}
            {isCartOpen && (
                <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true">
                    <div
                        className={`absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity duration-300 ${isAnimating ? 'opacity-100' : 'opacity-0'}`}
                        onClick={closeCart}
                    />
                    <div className={`absolute inset-y-0 right-0 w-full max-w-md bg-white dark:bg-gray-900 border-l border-gray-200 dark:border-gray-800 shadow-2xl transition-transform duration-300 ease-in-out flex flex-col ${isAnimating ? 'translate-x-0' : 'translate-x-full'}`}>
                        <div className="p-5 border-b border-gray-200 dark:border-gray-800 flex justify-between items-center">
                            <h2 className="text-lg font-semibold">Twoje zamówienie</h2>
                            <button onClick={closeCart} className="text-gray-400 hover:text-gray-900 dark:hover:text-gray-100 transition-colors p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800">
                                <X className="w-5 h-5" />
                            </button>
                        </div>
                        <div className="flex-1 overflow-y-auto p-5 space-y-3">
                            {renderCartItems()}
                        </div>
                        <div className="p-5 border-t border-gray-200 dark:border-gray-800">
                            <div className="flex justify-between items-center mb-4">
                                <span className="text-sm text-gray-500">Łącznie</span>
                                <span className="text-2xl font-bold">{totalValue.toFixed(2)} €</span>
                            </div>
                            <Button
                                onClick={handleCheckout}
                                disabled={cart.length === 0}
                                className="w-full font-semibold py-3"
                            >
                                Złóż zamówienie
                            </Button>
                            <p className="text-xs text-center text-gray-400 mt-3">Płatność online lub przelew. Bezpieczne połączenie.</p>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PortfolioStore;