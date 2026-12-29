import React, { useState, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { useCustomer } from '../context/CustomerContext';
import { useProducts } from '../hooks/useProducts';
import { useIsMobile } from '../hooks/useMediaQuery';
import { Search, Star, Filter, ArrowUpDown, Heart, ShoppingCart, Zap, X, ScanLine, Barcode } from 'lucide-react';
import { motion } from 'framer-motion';
import { api } from '../lib/api';
import { requireCustomerAuth } from '../lib/customerAuth';
import { isProductOutOfStock } from '../lib/stock';
import { ProductGridSkeleton, ScrollRevealCard } from '../components/common/Skeleton';
import { PrescriptionUploadModal } from '../components/common/PrescriptionUploadModal';
import { EanScannerModal } from '../components/common/EanScannerModal';
import { cleanEanCode, lookupProductByEan, EAN_VARIANT_SESSION_KEY } from '../lib/eanLookup';
import type { Product } from '../data/types';

const normalizeText = (s?: string | null) =>
  String(s || '').toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();

const stripPunct = (s?: string | null) =>
  normalizeText(s).replace(/[^a-z0-9\s]/g, '');

const FALLBACK_PRODUCT_IMG = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 200'><rect width='200' height='200' fill='%23F1F5F9'/><text x='100' y='106' text-anchor='middle' fill='%2394A3B8' font-family='Arial,sans-serif' font-size='14' font-weight='700'>No Image</text></svg>";

export const SearchPage: React.FC = () => {
  const { currentVertical, setCurrentVertical, searchQuery, setSearchQuery, navigateTo, addToCart } = useApp();
  const { wishlist, toggleWishlist: customerToggleWishlist } = useCustomer();
  const isMobile = useIsMobile();
  const { products: allProducts, loading } = useProducts();

  // Filters state
  const [sortBy, setSortBy] = useState<string>('relevance');
  const [rxModalProduct, setRxModalProduct] = useState<Product | null>(null);
  const [pendingBuyNowAfterRx, setPendingBuyNowAfterRx] = useState(false);
  const [eanScannerOpen, setEanScannerOpen] = useState(false);
  const [eanLookupError, setEanLookupError] = useState<string | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [selectedRatings, setSelectedRatings] = useState<number[]>([]);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [officialBrands, setOfficialBrands] = useState<string[]>([]);

  React.useEffect(() => {
    api.get<{ brands: any[] }>('/api/brands')
      .then(data => {
        if (data?.brands && Array.isArray(data.brands)) {
          setOfficialBrands(data.brands.filter((b: any) => b.isActive !== false).map((b: any) => b.name));
        }
      })
      .catch(() => {});
  }, []);

  const toggleCategory = (cat: string) => {
    setSelectedCategories(prev => {
      const exists = prev.some(c => c.toLowerCase() === cat.toLowerCase());
      return exists ? prev.filter(c => c.toLowerCase() !== cat.toLowerCase()) : [...prev, cat];
    });
  };

  const toggleBrand = (brand: string) => {
    setSelectedBrands(prev => {
      const targetKey = stripPunct(brand);
      const exists = prev.some(b => stripPunct(b) === targetKey);
      return exists ? prev.filter(b => stripPunct(b) !== targetKey) : [...prev, brand];
    });
  };

  const toggleRating = (star: number) => {
    setSelectedRatings(prev => 
      prev.includes(star) ? prev.filter(s => s !== star) : [...prev, star]
    );
  };

  const categories = useMemo(() => {
    const catSet = new Set<string>();
    allProducts
      .filter(p => p.vertical === currentVertical)
      .forEach(p => {
        const c = (p.category || '').trim();
        if (c) catSet.add(c);
      });
    return Array.from(catSet).sort((a, b) => a.localeCompare(b));
  }, [allProducts, currentVertical]);

  // Filter products
  const searchedProducts = useMemo(() => {
    let filtered = allProducts.filter(p => p.vertical === currentVertical);

    // Apply search query (multi-token, punctuation-tolerant matching across title, category, brand, description, tags, vendor)
    if (searchQuery.trim()) {
      const qNorm = normalizeText(searchQuery);
      const qStripped = stripPunct(searchQuery);
      const tokens = qStripped.split(' ').filter(Boolean);

      filtered = filtered.filter(p => {
        const variantEans = Array.isArray(p.variants)
          ? p.variants.map((v) => v.ean).filter(Boolean)
          : [];
        const haystackRaw = [
          p.title,
          p.category,
          p.brand,
          p.ean,
          ...variantEans,
          p.description,
          ...(p.tags || []),
          (p as any).vendor?.name,
        ].filter(Boolean).join(' ');
        const hNorm = normalizeText(haystackRaw);
        const hStripped = stripPunct(haystackRaw);

        if (hNorm.includes(qNorm) || (qStripped && hStripped.includes(qStripped))) {
          return true;
        }
        return tokens.length > 0 && tokens.every(tok => hStripped.includes(tok));
      });
    }

    // Apply categories filter
    if (selectedCategories.length > 0) {
      const selCatsLower = selectedCategories.map(c => normalizeText(c));
      filtered = filtered.filter(p => {
        const cat = normalizeText(p.category);
        return selCatsLower.includes(cat);
      });
    }

    // Apply multiple brands filter (punctuation-tolerant & case-insensitive)
    if (selectedBrands.length > 0) {
      const selectedBrandsClean = selectedBrands.map(b => stripPunct(b)).filter(Boolean);
      filtered = filtered.filter(p => {
        const prodBrandClean = stripPunct(p.brand);
        const prodTitleClean = stripPunct(p.title);
        if (prodBrandClean && selectedBrandsClean.includes(prodBrandClean)) return true;
        return selectedBrandsClean.some(b => prodTitleClean.includes(b));
      });
    }

    // Apply multiple ratings filter
    if (selectedRatings.length > 0) {
      const minStar = Math.min(...selectedRatings);
      filtered = filtered.filter(p => Number(p.rating || 0) >= minStar);
    }

    // Apply Sorting
    if (sortBy === 'price-low') {
      filtered.sort((a, b) => a.price - b.price);
    } else if (sortBy === 'price-high') {
      filtered.sort((a, b) => b.price - a.price);
    } else if (sortBy === 'rating') {
      filtered.sort((a, b) => b.rating - a.rating);
    }

    return filtered;
  }, [allProducts, currentVertical, searchQuery, selectedCategories, selectedBrands, selectedRatings, sortBy]);

  const brands = useMemo(() => {
    const brandMap = new Map<string, string>(); // lowercase -> display name
    const currentProducts = allProducts.filter(p => p.vertical === currentVertical);

    // 1. Collect brands explicitly set on products in current vertical
    currentProducts.forEach(p => {
      const b = (p.brand || '').trim();
      const key = stripPunct(b);
      if (key && !brandMap.has(key)) {
        brandMap.set(key, b);
      }
    });

    // 2. Match official platform brands against products in this vertical
    officialBrands.forEach(ob => {
      const obClean = stripPunct(ob);
      const hasMatch = currentProducts.some(p => {
        const pb = stripPunct(p.brand);
        const pt = stripPunct(p.title);
        return (pb && pb === obClean) || (obClean && pt.includes(obClean));
      });
      if (hasMatch && obClean && !brandMap.has(obClean)) {
        brandMap.set(obClean, ob);
      }
    });

    return Array.from(brandMap.values()).sort((a, b) => a.localeCompare(b));
  }, [allProducts, currentVertical, officialBrands]);

  const toggleWishlist = (productId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    customerToggleWishlist(productId);
  };

  const handleResetFilters = () => {
    setSelectedCategories([]);
    setSelectedBrands([]);
    setSelectedRatings([]);
    setSortBy('relevance');
  };

  const hasActiveFilters = selectedCategories.length > 0 || selectedBrands.length > 0 || selectedRatings.length > 0 || sortBy !== 'relevance';

  const handleEanResolved = async (rawCode: string) => {
    setEanLookupError(null);
    const { product, matchedVariantId, code } = await lookupProductByEan(rawCode, allProducts);
    if (product?.id) {
      if (matchedVariantId) {
        sessionStorage.setItem(EAN_VARIANT_SESSION_KEY, matchedVariantId);
      } else {
        sessionStorage.removeItem(EAN_VARIANT_SESSION_KEY);
      }
      if (product.vertical && product.vertical !== currentVertical) {
        setCurrentVertical(product.vertical);
      }
      navigateTo('detail', product.id);
      return;
    }
    setSearchQuery(code);
    setEanLookupError(`No exact EAN match for "${code}". Showing keyword results instead.`);
  };

  const isServices = currentVertical === 'services';

  const renderDesktop = () => {
    return (
      <div className="max-w-7xl mx-auto w-full flex gap-8 py-8 px-12 text-left font-sans text-brand-graphite">
        {/* Left Filter Sidebar */}
        <aside className="w-full max-w-[260px] p-5 border rounded-card shrink-0 h-fit lg:sticky lg:top-[140px] lg:max-h-[calc(100vh-156px)] lg:overflow-y-auto select-none shadow-premium bg-white border-brand-border">
          <div className="flex justify-between items-center border-b pb-3.5 mb-4 border-brand-border/60">
            <span className="font-black text-xs uppercase tracking-widest font-heading text-brand-graphite">Filters</span>
            {hasActiveFilters && (
              <button onClick={handleResetFilters} className="text-xs font-bold text-brand-blue hover:underline cursor-pointer">
                Clear All
              </button>
            )}
          </div>

          {/* Categories Filter */}
          {categories.length > 0 && (
            <div className="mb-5 pb-4 border-b border-brand-border/40">
              <div className="flex items-center justify-between mb-2.5">
                <span className="font-black text-xs uppercase text-brand-slate tracking-widest block font-heading">
                  Category {selectedCategories.length > 0 && `(${selectedCategories.length})`}
                </span>
                {selectedCategories.length > 0 && (
                  <button onClick={() => setSelectedCategories([])} className="text-[10px] font-bold text-brand-blue hover:underline cursor-pointer">
                    Reset
                  </button>
                )}
              </div>
              <div className="flex flex-col gap-2 font-bold pr-1">
                {categories.map(cat => {
                  const isChecked = selectedCategories.some(c => c.toLowerCase() === cat.toLowerCase());
                  return (
                    <label key={cat} className="flex items-center gap-2.5 text-xs text-brand-slate hover:text-brand-graphite cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleCategory(cat)}
                        className="rounded-[4px] border-brand-border text-brand-blue focus:ring-brand-blue focus:ring-1 w-4 h-4 cursor-pointer accent-blue-600"
                      />
                      <span className={isChecked ? 'text-brand-graphite font-black' : 'font-semibold'}>
                        {cat}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Brands Filter */}
          {brands.length > 0 && (
            <div className="mb-5 pb-4 border-b border-brand-border/40">
              <div className="flex items-center justify-between mb-2.5">
                <span className="font-black text-xs uppercase text-brand-slate tracking-widest block font-heading">
                  Brand {selectedBrands.length > 0 && `(${selectedBrands.length})`}
                </span>
                {selectedBrands.length > 0 && (
                  <button onClick={() => setSelectedBrands([])} className="text-[10px] font-bold text-brand-blue hover:underline cursor-pointer">
                    Reset
                  </button>
                )}
              </div>
              <div className="flex flex-col gap-2 font-bold pr-1">
                {brands.map(brand => {
                  const isChecked = selectedBrands.some(b => stripPunct(b) === stripPunct(brand));
                  return (
                    <label key={brand} className="flex items-center gap-2.5 text-xs text-brand-slate hover:text-brand-graphite cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleBrand(brand)}
                        className="rounded-[4px] border-brand-border text-brand-blue focus:ring-brand-blue focus:ring-1 w-4 h-4 cursor-pointer accent-blue-600"
                      />
                      <span className={isChecked ? 'text-brand-graphite font-black' : 'font-semibold'}>
                        {brand}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Customer Ratings Filter */}
          <div className="mb-5 pb-4 border-b border-brand-border/40">
            <span className="font-black text-xs uppercase text-brand-slate tracking-widest block mb-2.5 font-heading">Customer Rating</span>
            <div className="flex flex-col gap-2">
              {[4, 3, 2].map(star => (
                <label
                  key={star}
                  className="flex items-center gap-2.5 text-xs text-brand-slate hover:text-brand-graphite cursor-pointer select-none"
                >
                  <input
                    type="checkbox"
                    checked={selectedRatings.includes(star)}
                    onChange={() => toggleRating(star)}
                    className="rounded-[4px] border-brand-border text-brand-blue focus:ring-brand-blue focus:ring-1 w-4 h-4 cursor-pointer accent-blue-600"
                  />
                  <span className={`font-bold ${selectedRatings.includes(star) ? 'text-brand-blue font-extrabold' : ''}`}>
                    {star}★ &amp; above
                  </span>
                </label>
              ))}
            </div>
          </div>
        </aside>

        {/* Search Results Display */}
        <main className="flex-1">
          <div className="p-4 border rounded-card mb-6 flex flex-wrap justify-between items-center gap-3 shadow-premium bg-white border-brand-border">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-xs font-bold text-brand-slate">
                Showing <strong className="font-numbers text-brand-graphite">{searchedProducts.length}</strong> results for "{searchQuery || 'All catalog'}"
              </span>
              <button
                type="button"
                onClick={() => setEanScannerOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold shadow-xs cursor-pointer transition-colors"
              >
                <ScanLine size={13} />
                <span>Scan / Enter EAN</span>
              </button>
            </div>

            {/* Horizontal Sort Selector Pills */}
            <div className="flex items-center gap-1.5 bg-slate-50 p-1 rounded-xl border border-slate-200 text-xs">
              <span className="text-slate-400 font-bold px-2 flex items-center gap-1 text-[11px]">
                <ArrowUpDown size={12} /> Sort By:
              </span>
              {[
                { id: 'relevance', name: 'Relevance' },
                { id: 'price-low', name: 'Price: Low to High' },
                { id: 'price-high', name: 'Price: High to Low' },
                { id: 'rating', name: 'Top Rated' }
              ].map(opt => (
                <button
                  key={opt.id}
                  onClick={() => setSortBy(opt.id)}
                  className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                    sortBy === opt.id
                      ? 'bg-white text-brand-blue shadow-xs font-black'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.name}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <ProductGridSkeleton count={8} colsClass="grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5" />
          ) : searchedProducts.length === 0 ? (
            <div className="w-full py-16 bg-white border border-brand-border rounded-card flex flex-col items-center justify-center text-center p-6 shadow-premium">
              <span className="text-4xl mb-4">🔍</span>
              <h3 className="text-sm font-extrabold text-brand-graphite mb-1.5 font-heading">No matches found</h3>
              <p className="text-xs text-brand-slate max-w-sm mb-5 font-semibold">Try modifying filters or checking keywords spelling</p>
              <motion.button
                whileTap={{ scale: 0.95 }}
                onClick={() => { setSearchQuery(''); handleResetFilters(); }}
                className="px-5 py-2.5 bg-brand-blue text-white rounded-button text-xs font-extrabold shadow-premium hover:bg-blue-600 transition-colors uppercase tracking-wider"
              >
                Reset Search Filters
              </motion.button>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-5 select-none">
              {searchedProducts.map((product, idx) => {
                const discount = Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100);
                const isWishlisted = wishlist.includes(product.id);
                const outOfStock = isProductOutOfStock(product);
                return (
                  <ScrollRevealCard
                    key={product.id}
                    index={idx}
                    cols={3}
                    onClick={() => navigateTo('detail', product.id)}
                    className={`border rounded-card p-5 flex flex-col hover:shadow-hover-lift hover:-translate-y-1 transition-all duration-350 cursor-pointer group h-full relative isolate ${
                      isServices ? 'bg-[#2C2C2E] border-zinc-800 text-white' : 'bg-white border-brand-border'
                    }`}
                  >
                    {/* Wishlist Button */}
                    <motion.button
                      whileTap={{ scale: 0.85 }}
                      onClick={(e) => toggleWishlist(product.id, e)}
                      className="absolute top-3 right-3 p-1.5 rounded-full bg-white/90 text-zinc-400 hover:text-brand-red shadow-soft border border-brand-border transition-colors z-10"
                    >
                      <Heart size={12} className={isWishlisted ? "fill-brand-red text-brand-red" : ""} />
                    </motion.button>

                    <div className="w-full aspect-square flex items-center justify-center mb-5 bg-brand-elevated rounded-card border border-brand-border/40 p-2 overflow-hidden shadow-soft relative">
                      <img
                        src={product.image || FALLBACK_PRODUCT_IMG}
                        alt={product.title}
                        onError={(e) => { e.currentTarget.src = FALLBACK_PRODUCT_IMG; }}
                        className={`max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-300 ${outOfStock ? 'opacity-50 grayscale-[35%]' : ''}`}
                      />
                      {outOfStock && (
                        <span className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-md bg-red-600 text-white text-[10px] font-black uppercase tracking-wider shadow-sm">
                          Out of Stock
                        </span>
                      )}
                    </div>
                    <h3 className="text-xs font-bold text-brand-graphite line-clamp-2 leading-relaxed mb-2.5 min-h-[36px] group-hover:text-brand-blue transition-colors font-heading">
                      {product.title}
                    </h3>
                    {product.ean && (
                      <div className="inline-flex items-center gap-1 text-[10px] font-numbers font-bold text-slate-500 bg-slate-100/90 px-2 py-0.5 rounded-md mb-2 w-fit">
                        <Barcode size={11} className="text-slate-400 shrink-0" />
                        <span>EAN: {product.ean}</span>
                      </div>
                    )}
                    {Array.isArray(product.variants) && (() => {
                      const colors = Array.from(
                        new Map(
                          product.variants
                            .filter((v: any) => v.colorName)
                            .map((v: any) => [String(v.colorName).toLowerCase(), v.colorHex || '#64748b'])
                        ).entries()
                      );
                      if (colors.length < 2) return null;
                      return (
                        <div className="flex items-center gap-1.5 mb-2">
                          {colors.slice(0, 5).map(([cKey, cHex]) => (
                            <span
                              key={cKey}
                              className="w-3 h-3 rounded-full border border-slate-300 inline-block"
                              style={{ backgroundColor: cHex as string }}
                            />
                          ))}
                          {colors.length > 5 && (
                            <span className="text-[10px] font-bold text-slate-400">+{colors.length - 5}</span>
                          )}
                        </div>
                      );
                    })()}
                    <div className="flex items-center gap-2 mb-3 mt-auto leading-none">
                      <div className="flex items-center gap-0.5 bg-brand-green text-white font-extrabold text-xs px-1.5 py-0.5 rounded shadow-soft font-numbers">
                        <span>{product.rating}</span>
                        <Star size={8} className="fill-white text-white" />
                      </div>
                      <span className="text-xs text-brand-slate font-bold font-numbers">({product.ratingCount.toLocaleString('en-IN')})</span>
                    </div>
                    <div className="flex items-baseline gap-1.5 leading-none font-numbers mt-1">
                      <span className="text-sm font-extrabold text-brand-graphite">₹{product.price.toLocaleString('en-IN')}</span>
                      {product.originalPrice > product.price && (
                        <>
                          <span className="text-xs text-brand-slate line-through">₹{product.originalPrice.toLocaleString('en-IN')}</span>
                          <span className="text-xs font-black text-brand-orange uppercase tracking-wider">{discount}% Off</span>
                        </>
                      )}
                    </div>
                  </ScrollRevealCard>
                );
              })}
            </div>
          )}
        </main>
      </div>
    );
  };

  const renderMobile = () => {
    return (
      <div className="w-full flex flex-col gap-3 p-3 bg-[#FAF9F6] min-h-screen text-left pb-20 select-none text-brand-graphite font-sans">
        {/* Mobile Input Search Bar */}
        <div className="flex gap-2 bg-white p-2.5 rounded-[16px] shadow-soft items-center border border-brand-border">
          <Search size={15} className="text-brand-slate ml-1.5 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setEanLookupError(null);
              setSearchQuery(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && cleanEanCode(searchQuery).length >= 8) {
                void handleEanResolved(searchQuery);
              }
            }}
            placeholder="Search products, brands or EAN number..."
            className="w-full bg-transparent focus:outline-none text-xs font-semibold text-brand-graphite"
          />
          {searchQuery.trim().length > 0 && (
            <button
              type="button"
              onClick={() => {
                setEanLookupError(null);
                setSearchQuery('');
              }}
              className="p-1 rounded-full text-brand-slate hover:text-brand-graphite hover:bg-slate-100 shrink-0 cursor-pointer"
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setEanScannerOpen(true)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 text-white text-[10.5px] font-bold shrink-0 cursor-pointer"
            aria-label="Scan EAN barcode"
          >
            <ScanLine size={13} />
            <span>EAN</span>
          </button>
        </div>

        {eanLookupError && (
          <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-semibold flex items-center justify-between gap-2">
            <span>{eanLookupError}</span>
            <button type="button" onClick={() => setEanLookupError(null)} className="font-black text-amber-900">✕</button>
          </div>
        )}

        {/* Sort & Filter controls strip */}
        <div className="grid grid-cols-2 gap-2 bg-white p-2 rounded-[16px] shadow-soft border border-brand-border leading-none select-none font-heading">
          <button
            onClick={() => setMobileFilterOpen(true)}
            className="flex items-center justify-center gap-2 text-xs font-bold text-brand-slate border-r border-slate-100 py-1.5"
          >
            <Filter size={14} />
            <span>
              Filter
              {selectedCategories.length + selectedBrands.length + selectedRatings.length > 0
                ? ` (${selectedCategories.length + selectedBrands.length + selectedRatings.length})`
                : ''}
            </span>
          </button>
          <button
            onClick={() => {
              setSortBy(prev => prev === 'price-low' ? 'price-high' : 'price-low');
            }}
            className="flex items-center justify-center gap-2 text-xs font-bold text-brand-slate py-1.5"
          >
            <ArrowUpDown size={14} />
            <span>Sort Price</span>
          </button>
        </div>

        {loading ? (
          <ProductGridSkeleton count={6} colsClass="grid-cols-2 gap-3 mt-2" />
        ) : searchedProducts.length === 0 ? (
          <div className="w-full py-16 bg-white border border-brand-border rounded-[20px] flex flex-col items-center justify-center text-center p-6 shadow-soft mt-2">
            <span className="text-3xl mb-4">🔍</span>
            <h3 className="text-xs font-extrabold text-brand-graphite mb-1.5 font-heading">No matches found</h3>
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={() => { setSearchQuery(''); handleResetFilters(); }}
              className="px-4 py-2 bg-brand-blue text-white rounded-button text-xs font-black shadow mt-2 uppercase tracking-wider"
            >
              Reset Filters
            </motion.button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 mt-1">
            {searchedProducts.map((product, idx) => {
              const discount = Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100);
              const isWishlisted = wishlist.includes(product.id);
              const outOfStock = isProductOutOfStock(product);
              return (
                <ScrollRevealCard
                  key={product.id}
                  index={idx}
                  cols={2}
                  onClick={() => navigateTo('detail', product.id)}
                  className="bg-white border border-brand-border rounded-[20px] p-3 flex flex-col cursor-pointer relative shadow-soft isolate"
                >
                  {/* Wishlist Button */}
                  <motion.button
                    whileTap={{ scale: 0.85 }}
                    onClick={(e) => toggleWishlist(product.id, e)}
                    className="absolute top-2 right-2 p-1.5 rounded-full bg-white/95 text-zinc-400 hover:text-brand-red shadow-soft border border-brand-border transition-colors z-10"
                  >
                    <Heart size={10} className={isWishlisted ? "fill-brand-red text-brand-red" : ""} />
                  </motion.button>

                  <div className="w-full aspect-square flex items-center justify-center mb-2.5 bg-brand-elevated rounded-[20px] p-1.5 overflow-hidden shadow-soft border border-brand-border/40 relative">
                    <img
                      src={product.image || FALLBACK_PRODUCT_IMG}
                      alt={product.title}
                      onError={(e) => { e.currentTarget.src = FALLBACK_PRODUCT_IMG; }}
                      className={`max-h-full max-w-full object-contain ${outOfStock ? 'opacity-50 grayscale-[35%]' : ''}`}
                    />
                    {outOfStock && (
                      <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-md bg-red-600 text-white text-[9px] font-black uppercase tracking-wider shadow-xs">
                        Out of Stock
                      </span>
                    )}
                  </div>
                  <h3 className="text-xs font-bold text-brand-graphite line-clamp-2 leading-snug mb-1 min-h-[30px] font-heading">
                    {product.title}
                  </h3>
                  {product.ean && (
                    <div className="inline-flex items-center gap-1 text-[9.5px] font-numbers font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded mb-1 w-fit max-w-full truncate">
                      <Barcode size={10} className="text-slate-400 shrink-0" />
                      <span className="truncate">EAN: {product.ean}</span>
                    </div>
                  )}
                  {Array.isArray(product.variants) && (() => {
                    const colors = Array.from(
                      new Map(
                        product.variants
                          .filter((v: any) => v.colorName)
                          .map((v: any) => [String(v.colorName).toLowerCase(), v.colorHex || '#64748b'])
                      ).entries()
                    );
                    if (colors.length < 2) return null;
                    return (
                      <div className="flex items-center gap-1 mb-1">
                        {colors.slice(0, 5).map(([cKey, cHex]) => (
                          <span
                            key={cKey}
                            className="w-2.5 h-2.5 rounded-full border border-slate-300 inline-block"
                            style={{ backgroundColor: cHex as string }}
                          />
                        ))}
                        {colors.length > 5 && (
                          <span className="text-[9px] font-bold text-slate-400">+{colors.length - 5}</span>
                        )}
                      </div>
                    );
                  })()}
                  <div className="flex items-center gap-1.5 mb-1.5 mt-auto leading-none">
                    <div className="flex items-center gap-0.5 bg-brand-green text-white font-extrabold text-xs px-1.5 py-0.5 rounded shadow-soft font-numbers">
                      <span>{product.rating}</span>
                      <Star size={7} className="fill-white text-white" />
                    </div>
                    <span className="text-xs text-brand-slate font-bold font-numbers">({product.ratingCount.toLocaleString('en-IN')})</span>
                  </div>
                  <div className="flex items-baseline gap-1 mt-1 leading-none font-numbers">
                    <span className="text-xs font-extrabold text-brand-graphite">₹{product.price.toLocaleString('en-IN')}</span>
                    <span className="text-xs text-brand-slate line-through">₹{product.originalPrice.toLocaleString('en-IN')}</span>
                    <span className="text-xs font-black text-brand-orange uppercase tracking-wider">{discount}%</span>
                  </div>

                  {/* Action Buttons: Add to Cart & Buy Now */}
                  {outOfStock ? (
                    <div className="mt-2.5 pt-2 border-t border-brand-border/60">
                      <button
                        type="button"
                        disabled
                        onClick={(e) => e.stopPropagation()}
                        className="w-full py-1.5 px-2 rounded-lg bg-slate-100 border border-red-200 text-red-600 font-extrabold text-[10px] flex items-center justify-center uppercase tracking-wider cursor-not-allowed"
                      >
                        Out of Stock
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-1.5 mt-2.5 pt-2 border-t border-brand-border/60">
                      <motion.button
                        whileTap={{ scale: 0.94 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (product.vertical === 'services' || isServices) {
                            navigateTo('detail', product.id);
                            return;
                          }
                          if ((product.requiresPrescription || (product as any).prescriptionOptional) && !product.specs?.['Prescription URL']) {
                            if (!requireCustomerAuth('add medicines to your cart')) return;
                            setPendingBuyNowAfterRx(false);
                            setRxModalProduct(product);
                            return;
                          }
                          addToCart(product);
                        }}
                        className="py-1.5 px-1 rounded-lg bg-orange-50 hover:bg-orange-100 border border-brand-orange/30 text-brand-orange font-extrabold text-[10px] flex items-center justify-center gap-1 shadow-xs transition-colors"
                      >
                        <ShoppingCart size={11} className="text-brand-orange shrink-0" />
                        <span className="truncate">{product.vertical === 'services' || isServices ? 'Book Slot' : 'Add to Cart'}</span>
                      </motion.button>
                      <motion.button
                        whileTap={{ scale: 0.94 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (product.vertical === 'services' || isServices) {
                            navigateTo('detail', product.id);
                            return;
                          }
                          if (!requireCustomerAuth('buy this product')) return;
                          if ((product.requiresPrescription || (product as any).prescriptionOptional) && !product.specs?.['Prescription URL']) {
                            setPendingBuyNowAfterRx(true);
                            setRxModalProduct(product);
                            return;
                          }
                          if (addToCart(product)) navigateTo('cart');
                        }}
                        className="py-1.5 px-1 rounded-lg bg-brand-blue hover:bg-blue-900 text-white font-extrabold text-[10px] flex items-center justify-center gap-1 shadow-xs transition-colors"
                      >
                        <Zap size={11} className="fill-amber-400 text-amber-400 shrink-0" />
                        <span className="truncate">{product.vertical === 'services' || isServices ? 'Book Now' : 'Buy Now'}</span>
                      </motion.button>
                    </div>
                  )}
                </ScrollRevealCard>
              );
            })}
          </div>
        )}

        {/* Mobile Filter Drawer Sheet */}
        {mobileFilterOpen && (
          <div className="fixed inset-0 bg-brand-graphite/40 z-50 flex items-end justify-center">
            <div className="absolute inset-0" onClick={() => setMobileFilterOpen(false)} />
            <div className="w-full bg-white rounded-t-bottom-nav p-5 pb-8 z-50 text-left shadow-elevated border-t border-brand-border text-brand-graphite max-h-[85vh] overflow-y-auto">
              <div className="flex justify-between items-center border-b border-brand-border pb-3 mb-4 leading-none">
                <span className="font-extrabold text-sm font-heading">Filter &amp; Sort Options</span>
                <button onClick={() => setMobileFilterOpen(false)} className="text-brand-slate hover:text-brand-graphite font-bold p-1">
                  ✕
                </button>
              </div>

              {/* Sort By Selection */}
              <div className="mb-4">
                <span className="text-xs text-brand-slate font-black uppercase tracking-widest font-heading block mb-2">
                  Sort By
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'relevance', name: 'Relevance' },
                    { id: 'price-low', name: 'Price: Low to High' },
                    { id: 'price-high', name: 'Price: High to Low' },
                    { id: 'rating', name: 'Top Rated' }
                  ].map(opt => (
                    <button
                      key={opt.id}
                      onClick={() => setSortBy(opt.id)}
                      className={`py-2 text-center text-xs border rounded-xl font-bold transition-all cursor-pointer ${
                        sortBy === opt.id
                          ? 'bg-brand-blue text-white border-brand-blue shadow-xs font-black'
                          : 'bg-slate-50 text-brand-slate border-brand-border'
                      }`}
                    >
                      {opt.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Categories selection (Multi-Select) */}
              {categories.length > 0 && (
                <div className="mb-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-brand-slate font-black uppercase tracking-widest font-heading">
                      Category {selectedCategories.length > 0 && `(${selectedCategories.length})`}
                    </span>
                    {selectedCategories.length > 0 && (
                      <button onClick={() => setSelectedCategories([])} className="text-[11px] font-bold text-brand-blue hover:underline">
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto no-scrollbar pr-1">
                    {categories.map(cat => {
                      const isChecked = selectedCategories.some(c => c.toLowerCase() === cat.toLowerCase());
                      return (
                        <button
                          key={cat}
                          onClick={() => toggleCategory(cat)}
                          className={`px-3 py-1.5 rounded-full text-xs border transition-all cursor-pointer ${
                            isChecked
                              ? 'bg-brand-blue text-white border-brand-blue shadow-xs font-black'
                              : 'bg-slate-50 text-brand-slate border-brand-border'
                          }`}
                        >
                          {isChecked ? `✓ ${cat}` : cat}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Brands selection (Multi-Select) */}
              {brands.length > 0 && (
                <div className="mb-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-brand-slate font-black uppercase tracking-widest font-heading">
                      Select Brand {selectedBrands.length > 0 && `(${selectedBrands.length})`}
                    </span>
                    {selectedBrands.length > 0 && (
                      <button onClick={() => setSelectedBrands([])} className="text-[11px] font-bold text-brand-blue hover:underline">
                        Reset
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto no-scrollbar pr-1">
                    {brands.map(brand => {
                      const isChecked = selectedBrands.some(b => stripPunct(b) === stripPunct(brand));
                      return (
                        <button
                          key={brand}
                          onClick={() => toggleBrand(brand)}
                          className={`px-3 py-1.5 rounded-full text-xs border transition-all cursor-pointer ${
                            isChecked
                              ? 'bg-brand-blue text-white border-brand-blue shadow-xs font-black'
                              : 'bg-slate-50 text-brand-slate border-brand-border'
                          }`}
                        >
                          {isChecked ? `✓ ${brand}` : brand}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Ratings selection (Multi-Select) */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs text-brand-slate font-black uppercase tracking-widest font-heading">
                    Customer Rating {selectedRatings.length > 0 && `(${selectedRatings.length})`}
                  </span>
                  {selectedRatings.length > 0 && (
                    <button onClick={() => setSelectedRatings([])} className="text-[11px] font-bold text-brand-blue hover:underline">
                      Reset
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-2 font-bold">
                  {[4, 3, 2].map(star => {
                    const isChecked = selectedRatings.includes(star);
                    return (
                      <button
                        key={star}
                        onClick={() => toggleRating(star)}
                        className={`py-2 text-center text-xs border rounded-xl transition-all cursor-pointer ${
                          isChecked
                            ? 'border-brand-blue bg-blue-50 text-brand-blue font-bold shadow-xs'
                            : 'border-brand-border bg-slate-50 text-brand-slate'
                        }`}
                      >
                        {isChecked ? `✓ ${star}★ & above` : `${star}★ & above`}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={handleResetFilters}
                  className="w-full py-3 bg-slate-100 text-brand-graphite font-extrabold text-xs rounded-xl uppercase tracking-wider"
                >
                  Clear All
                </button>
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  onClick={() => setMobileFilterOpen(false)}
                  className="w-full py-3 bg-brand-blue hover:bg-blue-600 text-white font-extrabold text-xs rounded-xl uppercase tracking-wider shadow"
                >
                  Apply Filters
                </motion.button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {isMobile ? renderMobile() : renderDesktop()}
      <PrescriptionUploadModal
        isOpen={Boolean(rxModalProduct)}
        onClose={() => {
          setRxModalProduct(null);
          setPendingBuyNowAfterRx(false);
        }}
        productName={rxModalProduct?.title}
        isRequired={rxModalProduct?.requiresPrescription}
        onUploadSuccess={(data) => {
          if (rxModalProduct) {
            const rxProduct: Product = {
              ...rxModalProduct,
              specs: {
                ...rxModalProduct.specs,
                'Prescription URL': data.prescriptionUrl,
                'Prescription File': data.fileName,
                'Patient Name': data.patientName,
                'Patient Age': data.patientAge || '',
                'Doctor Note': data.notes || '',
              },
            };
            addToCart(rxProduct);
            setRxModalProduct(null);
            if (pendingBuyNowAfterRx) {
              setPendingBuyNowAfterRx(false);
              navigateTo('cart');
            }
          }
        }}
        onSkip={() => {
          if (rxModalProduct) {
            addToCart(rxModalProduct);
            setRxModalProduct(null);
            if (pendingBuyNowAfterRx) {
              setPendingBuyNowAfterRx(false);
              navigateTo('cart');
            }
          }
        }}
      />
      <EanScannerModal
        isOpen={eanScannerOpen}
        onClose={() => setEanScannerOpen(false)}
        title="Scan or Enter Product EAN"
        subtitle="Scan barcode or enter the EAN number to open the exact ShopIndia or Quick product."
        initialValue={cleanEanCode(searchQuery)}
        onScanSuccess={(code) => {
          void handleEanResolved(code);
        }}
      />
    </>
  );
};

