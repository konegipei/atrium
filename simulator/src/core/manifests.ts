// SPDX-FileCopyrightText: 2026 The Atrium Authors
// SPDX-License-Identifier: Apache-2.0

import { DEFAULT_REFERENCE_PROFILE } from '@atrium-protocol/appliance-sdk';
import type {
  HouseholdMcpState,
  InventoryItem,
  MealPlanItem,
  OutputLocale,
  ReferenceProfile,
} from '@atrium-protocol/protocol';

export {
  ALL_BUILTIN_APPLIANCE_IDS,
  ALL_BUILTIN_MANIFESTS,
  ApplianceManifestRegistry,
  BUILTIN_REFERENCE_PROFILES,
  DEFAULT_BREAKER_HARD_LIMIT_W,
  DEFAULT_REFERENCE_PROFILE,
  PHASE_A_APPLIANCE_IDS,
  PHASE_A_MANIFESTS,
  PHASE_B_APPLIANCE_IDS,
  PHASE_B_MANIFESTS,
  createBuiltinManifests,
  createDefaultPowerBudget,
  createPhaseAManifests,
  createPhaseBManifests,
  estimateModeCost,
  getProfileChaosDropTargetW,
  getProfilePowerSliderMinW,
  getReferenceProfile,
  listReferenceProfiles,
  validateAndNormalizeManifest,
} from '@atrium-protocol/appliance-sdk';

interface LocalizedInventoryPreset {
  item_id: string;
  zone: InventoryItem['zone'];
  expiry_days: number;
  sensing_source: InventoryItem['sensing_source'];
  en: { name: string; amount: string };
  ja: { name: string; amount: string };
}

const DEFAULT_INVENTORY_PRESETS: readonly LocalizedInventoryPreset[] = [
  // switch_room (Chilled, 7 items — partial_freeze -3C shelf-life extension targets)
  {
    item_id: 'inv-001',
    zone: 'switch_room',
    expiry_days: 1,
    sensing_source: 'vision_camera',
    en: { name: 'Chicken Thigh', amount: '350g' },
    ja: { name: '鶏もも肉', amount: '350g' },
  },
  {
    item_id: 'inv-002',
    zone: 'switch_room',
    expiry_days: 2,
    sensing_source: 'rfid',
    en: { name: 'Salmon Fillets', amount: '2 cuts' },
    ja: { name: '生鮭切り身', amount: '2切れ' },
  },
  {
    item_id: 'inv-003',
    zone: 'switch_room',
    expiry_days: 2,
    sensing_source: 'purchase_history',
    en: { name: 'Thinly Sliced Pork', amount: '300g' },
    ja: { name: '豚こま切れ肉', amount: '300g' },
  },
  {
    item_id: 'inv-004',
    zone: 'switch_room',
    expiry_days: 2,
    sensing_source: 'vision_camera',
    en: { name: 'Minced Beef & Pork', amount: '250g' },
    ja: { name: '合挽き肉', amount: '250g' },
  },
  {
    item_id: 'inv-005',
    zone: 'switch_room',
    expiry_days: 3,
    sensing_source: 'purchase_history',
    en: { name: 'Chicken Breast', amount: '300g' },
    ja: { name: '鶏むね肉', amount: '300g' },
  },
  {
    item_id: 'inv-006',
    zone: 'switch_room',
    expiry_days: 3,
    sensing_source: 'rfid',
    en: { name: 'Mackerel Fillets', amount: '2 cuts' },
    ja: { name: 'サバ切り身', amount: '2切れ' },
  },
  {
    item_id: 'inv-007',
    zone: 'switch_room',
    expiry_days: 7,
    sensing_source: 'rfid',
    en: { name: 'Sliced Bacon', amount: '1 pack' },
    ja: { name: 'ベーコン', amount: '1パック' },
  },

  // veg_room (11 items)
  {
    item_id: 'inv-008',
    zone: 'veg_room',
    expiry_days: 1,
    sensing_source: 'purchase_history',
    en: { name: 'Bean Sprouts', amount: '1 bag' },
    ja: { name: 'もやし', amount: '1袋' },
  },
  {
    item_id: 'inv-009',
    zone: 'veg_room',
    expiry_days: 2,
    sensing_source: 'vision_camera',
    en: { name: 'Spinach', amount: '1 bunch' },
    ja: { name: 'ほうれん草', amount: '1束' },
  },
  {
    item_id: 'inv-010',
    zone: 'veg_room',
    expiry_days: 3,
    sensing_source: 'vision_camera',
    en: { name: 'Shimeji Mushrooms', amount: '1 pack' },
    ja: { name: 'しめじ', amount: '1パック' },
  },
  {
    item_id: 'inv-011',
    zone: 'veg_room',
    expiry_days: 4,
    sensing_source: 'weight_sensor',
    en: { name: 'Cabbage', amount: '0.5 head' },
    ja: { name: 'キャベツ', amount: '1/2玉' },
  },
  {
    item_id: 'inv-012',
    zone: 'veg_room',
    expiry_days: 4,
    sensing_source: 'vision_camera',
    en: { name: 'Tomatoes', amount: '3 pcs' },
    ja: { name: 'トマト', amount: '3個' },
  },
  {
    item_id: 'inv-013',
    zone: 'veg_room',
    expiry_days: 4,
    sensing_source: 'vision_camera',
    en: { name: 'Cucumbers', amount: '2 pcs' },
    ja: { name: 'きゅうり', amount: '2本' },
  },
  {
    item_id: 'inv-014',
    zone: 'veg_room',
    expiry_days: 5,
    sensing_source: 'vision_camera',
    en: { name: 'Green Peppers', amount: '4 pcs' },
    ja: { name: 'ピーマン', amount: '4個' },
  },
  {
    item_id: 'inv-015',
    zone: 'veg_room',
    expiry_days: 5,
    sensing_source: 'vision_camera',
    en: { name: 'Green Onion', amount: '1 stalk' },
    ja: { name: '長ねぎ', amount: '1本' },
  },
  {
    item_id: 'inv-016',
    zone: 'veg_room',
    expiry_days: 8,
    sensing_source: 'weight_sensor',
    en: { name: 'Carrots', amount: '2 pcs' },
    ja: { name: 'にんじん', amount: '2本' },
  },
  {
    item_id: 'inv-017',
    zone: 'veg_room',
    expiry_days: 12,
    sensing_source: 'weight_sensor',
    en: { name: 'Onions', amount: '3 pcs' },
    ja: { name: '玉ねぎ', amount: '3個' },
  },
  {
    item_id: 'inv-018',
    zone: 'veg_room',
    expiry_days: 14,
    sensing_source: 'weight_sensor',
    en: { name: 'Potatoes', amount: '4 pcs' },
    ja: { name: 'じゃがいも', amount: '4個' },
  },

  // main_room (10 items)
  {
    item_id: 'inv-019',
    zone: 'main_room',
    expiry_days: 2,
    sensing_source: 'multimodal',
    en: { name: 'Milk', amount: '500ml' },
    ja: { name: '牛乳', amount: '500ml' },
  },
  {
    item_id: 'inv-020',
    zone: 'main_room',
    expiry_days: 3,
    sensing_source: 'purchase_history',
    en: { name: 'Firm Tofu', amount: '1 block' },
    ja: { name: '木綿豆腐', amount: '1丁' },
  },
  {
    item_id: 'inv-021',
    zone: 'main_room',
    expiry_days: 4,
    sensing_source: 'multimodal',
    en: { name: 'Plain Yogurt', amount: '400g' },
    ja: { name: 'プレーンヨーグルト', amount: '400g' },
  },
  {
    item_id: 'inv-022',
    zone: 'main_room',
    expiry_days: 5,
    sensing_source: 'rfid',
    en: { name: 'Natto', amount: '3 packs' },
    ja: { name: '納豆', amount: '3パック' },
  },
  {
    item_id: 'inv-023',
    zone: 'main_room',
    expiry_days: 6,
    sensing_source: 'vision_camera',
    en: { name: 'Eggs', amount: '8 pcs' },
    ja: { name: '卵', amount: '8個' },
  },
  {
    item_id: 'inv-024',
    zone: 'main_room',
    expiry_days: 10,
    sensing_source: 'rfid',
    en: { name: 'Sliced Cheese', amount: '5 slices' },
    ja: { name: 'スライスチーズ', amount: '5枚' },
  },
  {
    item_id: 'inv-025',
    zone: 'main_room',
    expiry_days: 20,
    sensing_source: 'weight_sensor',
    en: { name: 'Unsalted Butter', amount: '150g' },
    ja: { name: 'バター', amount: '150g' },
  },
  {
    item_id: 'inv-026',
    zone: 'main_room',
    expiry_days: 30,
    sensing_source: 'weight_sensor',
    en: { name: 'Miso Paste', amount: '400g' },
    ja: { name: '味噌', amount: '400g' },
  },
  {
    item_id: 'inv-027',
    zone: 'main_room',
    expiry_days: 60,
    sensing_source: 'multimodal',
    en: { name: 'Soy Sauce', amount: '350ml' },
    ja: { name: '醤油', amount: '350ml' },
  },
  {
    item_id: 'inv-028',
    zone: 'main_room',
    expiry_days: 45,
    sensing_source: 'multimodal',
    en: { name: 'Noodle Soup Base', amount: '300ml' },
    ja: { name: 'めんつゆ', amount: '300ml' },
  },

  // freezer (6 items)
  {
    item_id: 'inv-029',
    zone: 'freezer',
    expiry_days: 21,
    sensing_source: 'weight_sensor',
    en: { name: 'Frozen Broccoli', amount: '250g' },
    ja: { name: '冷凍ブロッコリー', amount: '250g' },
  },
  {
    item_id: 'inv-030',
    zone: 'freezer',
    expiry_days: 25,
    sensing_source: 'rfid',
    en: { name: 'Frozen Gyoza', amount: '12 pcs' },
    ja: { name: '冷凍餃子', amount: '12個' },
  },
  {
    item_id: 'inv-031',
    zone: 'freezer',
    expiry_days: 30,
    sensing_source: 'purchase_history',
    en: { name: 'Frozen Udon', amount: '3 packs' },
    ja: { name: '冷凍うどん', amount: '3玉' },
  },
  {
    item_id: 'inv-032',
    zone: 'freezer',
    expiry_days: 30,
    sensing_source: 'rfid',
    en: { name: 'Frozen Peeled Shrimp', amount: '200g' },
    ja: { name: 'むきえび（冷凍）', amount: '200g' },
  },
  {
    item_id: 'inv-033',
    zone: 'freezer',
    expiry_days: 35,
    sensing_source: 'weight_sensor',
    en: { name: 'Frozen Edamame', amount: '250g' },
    ja: { name: '冷凍枝豆', amount: '250g' },
  },
  {
    item_id: 'inv-034',
    zone: 'freezer',
    expiry_days: 40,
    sensing_source: 'weight_sensor',
    en: { name: 'Frozen Corn', amount: '200g' },
    ja: { name: '冷凍コーン', amount: '200g' },
  },
];

const DEFAULT_INVENTORY_PRESET_MAP = new Map<string, LocalizedInventoryPreset>(
  DEFAULT_INVENTORY_PRESETS.map((p) => [p.item_id, p])
);

const DEFAULT_MEAL_PLANS: Record<OutputLocale, readonly MealPlanItem[]> = {
  en: [
    {
      day: 'Today (Dinner)',
      menu: 'Herb Grilled Chicken, Spinach & Bean Sprout Soup',
      ingredients: ['Chicken Thigh 350g', 'Bean Sprouts 1 bag', 'Spinach 1 bunch', 'Miso Paste'],
      status: 'scheduled',
    },
    {
      day: 'Tomorrow (Dinner)',
      menu: 'Foil-Baked Salmon with Shimeji & Cabbage Salad',
      ingredients: ['Salmon Fillets 2 cuts', 'Shimeji Mushrooms 1 pack', 'Cabbage 0.25 head', 'Unsalted Butter'],
      status: 'scheduled',
    },
    {
      day: 'Day 3 (Dinner)',
      menu: 'Ginger Pork Stir-Fry with Cabbage & Chilled Tofu',
      ingredients: ['Thinly Sliced Pork 300g', 'Cabbage 0.25 head', 'Onions 1 pc', 'Firm Tofu 0.5 block'],
      status: 'scheduled',
    },
  ],
  ja: [
    {
      day: '今日（夕食）',
      menu: '鶏もも肉のハーブグリル・もやしとほうれん草の味噌汁',
      ingredients: ['鶏もも肉 350g', 'もやし 1袋', 'ほうれん草 1束', '味噌'],
      status: 'scheduled',
    },
    {
      day: '明日（夕食）',
      menu: '鮭としめじのバター醤油ホイル焼き・キャベツサラダ',
      ingredients: ['生鮭切り身 2切れ', 'しめじ 1パック', 'キャベツ 1/4玉', 'バター'],
      status: 'scheduled',
    },
    {
      day: '明後日（夕食）',
      menu: '豚こまの生姜焼き・キャベツ千切り・冷奴',
      ingredients: ['豚こま切れ肉 300g', 'キャベツ 1/4玉', '玉ねぎ 1個', '木綿豆腐 1/2丁'],
      status: 'scheduled',
    },
  ],
};

function cloneMealPlan(items: readonly MealPlanItem[]): MealPlanItem[] {
  return items.map((m) => ({
    ...m,
    ingredients: [...m.ingredients],
  }));
}

function createBudgetDefaultsForProfile(
  profile: ReferenceProfile
): HouseholdMcpState['budget'] {
  if (profile.billing.currency === 'JPY') {
    return {
      monthlyLimit: 12000,
      currentSpent: 10950,
      dailyTarget: 150,
      todaySpent: 92,
      savingPriority: true,
      currency: 'JPY',
    };
  }
  if (profile.billing.currency === 'EUR') {
    return {
      monthlyLimit: 110,
      currentSpent: 96,
      dailyTarget: 4.5,
      todaySpent: 3.1,
      savingPriority: true,
      currency: 'EUR',
    };
  }
  if (profile.billing.currency === 'USD') {
    return {
      monthlyLimit: 120,
      currentSpent: 104,
      dailyTarget: 4.8,
      todaySpent: 3.2,
      savingPriority: true,
      currency: 'USD',
    };
  }
  const monthlyLimit = Math.max(10, Math.round(profile.billing.default_tariff_per_kwh * 380));
  const dailyTarget = Number((monthlyLimit / 30).toFixed(2));
  return {
    monthlyLimit,
    currentSpent: Number((monthlyLimit * 0.88).toFixed(2)),
    dailyTarget,
    todaySpent: Number((dailyTarget * 0.65).toFixed(2)),
    savingPriority: true,
    currency: profile.billing.currency,
  };
}

export function createInitialHouseholdMcp(
  locale: OutputLocale = 'en',
  profile: ReferenceProfile = DEFAULT_REFERENCE_PROFILE
): HouseholdMcpState {
  return {
    budget: createBudgetDefaultsForProfile(profile),
    schedule: {
      expectedReturnTime: '20:00',
      presenceStatus: 'out',
      bathPreferredTime: '20:30',
      hasGuests: false,
    },
    inventory: DEFAULT_INVENTORY_PRESETS.map((preset) => ({
      item_id: preset.item_id,
      name: preset[locale].name,
      amount: preset[locale].amount,
      expiry_days: preset.expiry_days,
      zone: preset.zone,
      sensing_source: preset.sensing_source,
    })),
    mealPlan: cloneMealPlan(DEFAULT_MEAL_PLANS[locale]),
    eventWatches: [],
  };
}

/**
 * Localizes only untouched default inventory items and the untouched default meal plan
 * when switching UI locale (`JA | EN`), preserving user edits, custom items, and AI plans.
 */
export function localizeDefaultHouseholdMcp(
  mcp: HouseholdMcpState,
  prevLocale: OutputLocale,
  nextLocale: OutputLocale
): HouseholdMcpState {
  if (prevLocale === nextLocale) return mcp;

  const localizedInventory = mcp.inventory.map((item) => {
    const preset = DEFAULT_INVENTORY_PRESET_MAP.get(item.item_id);
    if (!preset) return item;
    if (item.name !== preset[prevLocale].name) return item;
    return {
      ...item,
      name: preset[nextLocale].name,
      amount: item.amount === preset[prevLocale].amount ? preset[nextLocale].amount : item.amount,
    };
  });

  const prevDefaultPlan = DEFAULT_MEAL_PLANS[prevLocale];
  const isUntouchedDefaultPlan =
    mcp.mealPlan.length === prevDefaultPlan.length &&
    mcp.mealPlan.every((entry, idx) => {
      const def = prevDefaultPlan[idx];
      return entry.status === 'scheduled' && entry.day === def.day && entry.menu === def.menu;
    });

  return {
    ...mcp,
    inventory: localizedInventory,
    mealPlan: isUntouchedDefaultPlan ? cloneMealPlan(DEFAULT_MEAL_PLANS[nextLocale]) : mcp.mealPlan,
  };
}
