import { db, schema, whenDbReady } from "./index";
import { hash } from "@node-rs/argon2";
import { eq } from "drizzle-orm";

async function seed() {
  console.log("🌱 Seeding database (USA Desi Restaurant Demo)...");

  const [existingOrg] = await db
    .select({ id: schema.organizations.id })
    .from(schema.organizations)
    .where(eq(schema.organizations.slug, "demo"))
    .limit(1);

  if (existingOrg) {
    console.log("ℹ️ Seed already executed previously (slug: demo).");
    console.log("   No changes made to avoid duplicates.");
    process.exit(0);
  }

  // 1. Create organization
  const [org] = await db
    .insert(schema.organizations)
    .values({
      name: "Spice & Charcoal Grill",
      slug: "demo",
      legal_name: "Spice & Charcoal Grill LLC",
      plan: "pro",
      settings: { theme: "default", sunat_enabled: false },
    })
    .returning();

  console.log(`✅ Organization: ${org.name} (${org.id})`);

  // 2. Create branch (USA defaults: USD, America/New_York, 8.25% sales tax)
  const [branch] = await db
    .insert(schema.branches)
    .values({
      organization_id: org.id,
      name: "Main Branch",
      slug: "main",
      public_code: "SPICE1",
      address: "1420 Oak Tree Rd, Iselin, NJ 08830",
      phone: "+1 (732) 555-0194",
      timezone: "America/New_York",
      currency: "USD",
      tax_rate: 825, // 8.25% US sales tax
      settings: {},
    })
    .returning();

  console.log(`✅ Branch: ${branch.name} (${branch.id})`);

  // 3. Create admin user
  const passwordHash = await hash("admin12345");

  const [admin] = await db
    .insert(schema.users)
    .values({
      organization_id: org.id,
      email: "admin@restai.pe",
      password_hash: passwordHash,
      name: "Tariq Mahmood",
      role: "org_admin",
    })
    .returning();

  await db.insert(schema.userBranches).values({
    user_id: admin.id,
    branch_id: branch.id,
  });

  console.log(`✅ Admin: ${admin.email} (password: admin12345)`);

  // 4. Create staff users
  const staffData = [
    { email: "gerente@restai.pe", name: "Ayesha Khan", role: "branch_manager" as const, password: "gerente123" },
    { email: "cajero@restai.pe", name: "Hamza Ali", role: "cashier" as const, password: "cajero1234" },
    { email: "mesero@restai.pe", name: "Bilal Ahmed", role: "waiter" as const, password: "mesero1234" },
    { email: "cocina@restai.pe", name: "Chef Imran", role: "kitchen" as const, password: "cocina1234" },
  ];

  for (const s of staffData) {
    const ph = await hash(s.password);
    const [user] = await db
      .insert(schema.users)
      .values({
        organization_id: org.id,
        email: s.email,
        password_hash: ph,
        name: s.name,
        role: s.role,
      })
      .returning();

    await db.insert(schema.userBranches).values({
      user_id: user.id,
      branch_id: branch.id,
    });

    console.log(`✅ Staff: ${s.email} (${s.role}, password: ${s.password})`);
  }

  // 5. Create Desi kitchen stations
  const stationDefs = [
    { name: "BBQ & Charcoal", slug: "bbq-charcoal", color: "#ea580c", sort_order: 1 },
    { name: "Tandoor", slug: "tandoor", color: "#d97706", sort_order: 2 },
    { name: "Karahi & Deg", slug: "karahi-deg", color: "#dc2626", sort_order: 3 },
    { name: "Drinks & Chai", slug: "drinks-chai", color: "#0284c7", sort_order: 4 },
    { name: "Expo / Starters", slug: "expo-starters", color: "#16a34a", sort_order: 5 },
  ];

  const createdStations: Array<typeof schema.kitchenStations.$inferSelect> = [];
  for (const st of stationDefs) {
    const [station] = await db
      .insert(schema.kitchenStations)
      .values({
        organization_id: org.id,
        branch_id: branch.id,
        ...st,
      })
      .returning();
    createdStations.push(station);
  }
  console.log(`✅ ${createdStations.length} kitchen stations created`);

  const stationBySlug = new Map(createdStations.map((s) => [s.slug, s.id]));

  // 5b. Create menu categories linked to kitchen stations
  const categories = [
    { name: "Appetizers & Street Food", description: "Crispy starters and chaat favorites", sort_order: 1, stationSlug: "expo-starters" },
    { name: "Biryani & Rice", description: "Slow-cooked aromatic basmati classics", sort_order: 2, stationSlug: "karahi-deg" },
    { name: "Qorma & Karahi", description: "Rich traditional curries and wok-seared specials", sort_order: 3, stationSlug: "karahi-deg" },
    { name: "Charcoal BBQ", description: "Smoky skewers and tikka fresh off the grill", sort_order: 4, stationSlug: "bbq-charcoal" },
    { name: "Tandoor Breads", description: "Hand-stretched clay oven naan and roti", sort_order: 5, stationSlug: "tandoor" },
    { name: "Drinks & Chai", description: "Refreshing lassi, coolers, and brewed chai", sort_order: 6, stationSlug: "drinks-chai" },
    { name: "Desserts", description: "Traditional South Asian sweets", sort_order: 7, stationSlug: "expo-starters" },
  ];

  const createdCategories = [];
  for (const cat of categories) {
    const { stationSlug, ...rest } = cat;
    const [c] = await db
      .insert(schema.menuCategories)
      .values({
        branch_id: branch.id,
        organization_id: org.id,
        station_id: stationBySlug.get(stationSlug) ?? null,
        ...rest,
      })
      .returning();
    createdCategories.push(c);
  }

  console.log(`✅ ${createdCategories.length} categories created`);

  // 6. Create menu items (prices in cents - USD)
  const menuItems = [
    // Appetizers & Street Food
    { categoryIdx: 0, name: "Chicken Samosa (2 pcs)", price: 699, prep: 8, desc: "Crispy pastry stuffed with spiced minced chicken & herbs" },
    { categoryIdx: 0, name: "Beef Seekh Kabab Roll", price: 1099, prep: 10, desc: "Paratha wrap with smoky beef kabab, red onions & mint chutney" },
    { categoryIdx: 0, name: "Masala Fries", price: 599, prep: 7, desc: "Crispy fries tossed in tangy chaat masala" },
    // Biryani & Rice
    { categoryIdx: 1, name: "Chicken Dum Biryani", price: 1599, prep: 15, desc: "Layered saffron basmati rice & spiced chicken, served with raita" },
    { categoryIdx: 1, name: "Goat Dum Biryani", price: 1999, prep: 18, desc: "Slow-steamed tender goat & aged basmati rice with whole spices" },
    { categoryIdx: 1, name: "Chicken Tikka Biryani", price: 1749, prep: 16, desc: "Charcoal-grilled chicken tikka layered over fragrant biryani rice" },
    // Qorma & Karahi
    { categoryIdx: 2, name: "Chicken Qorma", price: 1699, prep: 15, desc: "Royal braised chicken in fried-onion, yogurt & cardamom gravy" },
    { categoryIdx: 2, name: "Mutton Qorma", price: 2199, prep: 18, desc: "Slow-simmered goat curry in rich aromatic qorma masala" },
    { categoryIdx: 2, name: "Chicken Karahi", price: 2499, prep: 22, desc: "Wok-tossed with fresh tomatoes, ginger, green chilies & crushed coriander" },
    { categoryIdx: 2, name: "Slow-Cooked Beef Nihari", price: 1999, prep: 15, desc: "Overnight braised beef shank stew topped with ginger & cilantro" },
    // Charcoal BBQ
    { categoryIdx: 3, name: "Chicken Tikka (Quarter)", price: 1499, prep: 18, desc: "Bone-in smoky chargrilled chicken marinated in yogurt & spices" },
    { categoryIdx: 3, name: "Beef Seekh Kabab (2 Skewers)", price: 1599, prep: 15, desc: "Hand-minced seasoned beef skewers grilled over live charcoal" },
    { categoryIdx: 3, name: "Chicken Malai Boti", price: 1699, prep: 16, desc: "Creamy boneless chicken cubes marinated in cheese, cream & white pepper" },
    { categoryIdx: 3, name: "Mixed Grill BBQ Platter", price: 3299, prep: 25, desc: "Chicken Tikka, Beef Seekh Kabab, Malai Boti & 2 Garlic Naans", isCombo: true },
    // Tandoor Breads
    { categoryIdx: 4, name: "Garlic Naan", price: 399, prep: 5, desc: "Tandoor-baked flatbread brushed with roasted garlic butter" },
    { categoryIdx: 4, name: "Butter Naan", price: 349, prep: 5, desc: "Soft clay-oven flatbread finished with melted butter" },
    { categoryIdx: 4, name: "Tandoori Roti", price: 299, prep: 4, desc: "Whole-wheat flatbread baked crisp in the clay tandoor" },
    // Drinks & Chai
    { categoryIdx: 5, name: "Mango Lassi", price: 549, prep: 3, desc: "Chilled sweet Alphonso mango & yogurt smoothie" },
    { categoryIdx: 5, name: "Mint Margarita", price: 599, prep: 4, desc: "Fresh lime, crushed mint & sparkling cooler" },
    { categoryIdx: 5, name: "Kashmiri Pink Chai", price: 449, prep: 5, desc: "Creamy slow-brewed pink tea topped with crushed pistachios" },
    { categoryIdx: 5, name: "Masala Chai", price: 399, prep: 4, desc: "Traditional spiced milk tea brewed with cardamom & ginger" },
    // Desserts
    { categoryIdx: 6, name: "Gulab Jamun (2 pcs)", price: 599, prep: 5, desc: "Warm milk-solid dumplings in rose-cardamom syrup" },
    { categoryIdx: 6, name: "Saffron Rice Kheer", price: 649, prep: 4, desc: "Chilled creamy rice pudding garnished with almonds & pistachios" },
  ];

  for (const item of menuItems) {
    await db.insert(schema.menuItems).values({
      category_id: createdCategories[item.categoryIdx].id,
      branch_id: branch.id,
      organization_id: org.id,
      name: item.name,
      description: item.desc || null,
      price: item.price,
      preparation_time_min: item.prep,
      is_combo: Boolean((item as any).isCombo),
    });
  }

  console.log(`✅ ${menuItems.length} Desi menu items created`);

  // 6b. Create modifier groups and modifiers
  const modGroups = [
    {
      name: "Spice Level",
      min_selections: 1,
      max_selections: 1,
      is_required: true,
      modifiers: [
        { name: "Mild", price: 0 },
        { name: "Medium", price: 0 },
        { name: "Spicy", price: 0 },
        { name: "Desi Hot", price: 0 },
      ],
      linkToItems: [
        "Chicken Dum Biryani",
        "Goat Dum Biryani",
        "Chicken Tikka Biryani",
        "Chicken Qorma",
        "Mutton Qorma",
        "Chicken Karahi",
        "Slow-Cooked Beef Nihari",
        "Chicken Tikka (Quarter)",
        "Beef Seekh Kabab (2 Skewers)",
        "Mixed Grill BBQ Platter",
      ],
    },
    {
      name: "Portion Size",
      min_selections: 1,
      max_selections: 1,
      is_required: true,
      modifiers: [
        { name: "Half", price: 0 },
        { name: "Full (Family)", price: 1400 },
      ],
      linkToItems: ["Chicken Karahi"],
    },
    {
      name: "Add-ons",
      min_selections: 0,
      max_selections: 4,
      is_required: false,
      modifiers: [
        { name: "Extra Mint Raita", price: 199 },
        { name: "Extra Garlic Naan", price: 399 },
        { name: "Tamarind Chutney", price: 150 },
        { name: "Extra Meat Portion", price: 599 },
      ],
      linkToItems: [
        "Chicken Dum Biryani",
        "Goat Dum Biryani",
        "Chicken Qorma",
        "Mutton Qorma",
        "Chicken Karahi",
        "Mixed Grill BBQ Platter",
      ],
    },
    {
      name: "Cut Preference",
      min_selections: 1,
      max_selections: 1,
      is_required: false,
      modifiers: [
        { name: "Leg / Thigh", price: 0 },
        { name: "Breast", price: 100 },
      ],
      linkToItems: ["Chicken Tikka (Quarter)"],
    },
  ];

  const allCreatedItems = await db
    .select()
    .from(schema.menuItems)
    .where(eq(schema.menuItems.branch_id, branch.id));
  const itemNameMap = new Map(allCreatedItems.map((i) => [i.name, i.id]));

  let modGroupCount = 0;
  let modCount = 0;
  let linkCount = 0;

  for (const group of modGroups) {
    const [createdGroup] = await db
      .insert(schema.modifierGroups)
      .values({
        branch_id: branch.id,
        organization_id: org.id,
        name: group.name,
        min_selections: group.min_selections,
        max_selections: group.max_selections,
        is_required: group.is_required,
      })
      .returning();
    modGroupCount++;

    for (const mod of group.modifiers) {
      await db.insert(schema.modifiers).values({
        group_id: createdGroup.id,
        name: mod.name,
        price: mod.price,
      });
      modCount++;
    }

    for (const itemName of group.linkToItems) {
      const itemId = itemNameMap.get(itemName);
      if (itemId) {
        await db
          .insert(schema.menuItemModifierGroups)
          .values({ item_id: itemId, group_id: createdGroup.id })
          .onConflictDoNothing();
        linkCount++;
      }
    }
  }

  console.log(`✅ ${modGroupCount} modifier groups, ${modCount} modifiers, ${linkCount} links`);

  // 6b2. Link Mixed Grill BBQ Platter combo components
  const platterId = itemNameMap.get("Mixed Grill BBQ Platter");
  if (platterId) {
    const components = [
      { name: "Chicken Tikka (Quarter)", qty: 1 },
      { name: "Beef Seekh Kabab (2 Skewers)", qty: 1 },
      { name: "Chicken Malai Boti", qty: 1 },
      { name: "Garlic Naan", qty: 2 },
    ];
    for (const comp of components) {
      const compId = itemNameMap.get(comp.name);
      if (compId) {
        await db
          .insert(schema.menuComboItems)
          .values({ combo_item_id: platterId, component_item_id: compId, quantity: comp.qty })
          .onConflictDoNothing();
      }
    }
  }

  // 6c. Create spaces
  const [mainDining] = await db
    .insert(schema.spaces)
    .values({ branch_id: branch.id, organization_id: org.id, name: "Main Dining", floor_number: 1, sort_order: 1 })
    .returning();
  const [patio] = await db
    .insert(schema.spaces)
    .values({ branch_id: branch.id, organization_id: org.id, name: "Patio", floor_number: 1, sort_order: 2 })
    .returning();
  const [booths] = await db
    .insert(schema.spaces)
    .values({ branch_id: branch.id, organization_id: org.id, name: "Family Booths", floor_number: 1, sort_order: 3 })
    .returning();

  console.log("✅ 3 spaces created (Main Dining, Patio, Family Booths)");

  // 7. Create tables (assigned to spaces with non-overlapping floor-plan positions)
  const tableConfigs = [
    { number: 1, capacity: 2, space_id: mainDining.id, shape: "round", position_x: 80, position_y: 80 },
    { number: 2, capacity: 2, space_id: mainDining.id, shape: "round", position_x: 260, position_y: 80 },
    { number: 3, capacity: 4, space_id: mainDining.id, shape: "square", position_x: 440, position_y: 80 },
    { number: 4, capacity: 4, space_id: mainDining.id, shape: "square", position_x: 640, position_y: 80 },
    { number: 5, capacity: 6, space_id: mainDining.id, shape: "rect", position_x: 140, position_y: 280 },
    { number: 6, capacity: 6, space_id: mainDining.id, shape: "rect", position_x: 420, position_y: 280 },
    { number: 7, capacity: 4, space_id: patio.id, shape: "round", position_x: 100, position_y: 120 },
    { number: 8, capacity: 4, space_id: patio.id, shape: "round", position_x: 320, position_y: 120 },
    { number: 9, capacity: 8, space_id: patio.id, shape: "rect", position_x: 100, position_y: 320 },
    { number: 10, capacity: 8, space_id: patio.id, shape: "rect", position_x: 360, position_y: 320 },
    { number: 11, capacity: 4, space_id: booths.id, shape: "square", position_x: 100, position_y: 120 },
    { number: 12, capacity: 4, space_id: booths.id, shape: "square", position_x: 320, position_y: 120 },
    { number: 13, capacity: 6, space_id: booths.id, shape: "rect", position_x: 100, position_y: 320 },
    { number: 14, capacity: 8, space_id: booths.id, shape: "rect", position_x: 380, position_y: 320 },
  ];

  // 7b. Create floor plan fixtures for Main Dining (Kitchen, Chai Bar, Entrance)
  await db.insert(schema.spaceFixtures).values([
    {
      space_id: mainDining.id,
      branch_id: branch.id,
      organization_id: org.id,
      kind: "kitchen",
      label: "Tandoor & Kitchen",
      position_x: 860,
      position_y: 60,
      width: 260,
      height: 160,
    },
    {
      space_id: mainDining.id,
      branch_id: branch.id,
      organization_id: org.id,
      kind: "bar",
      label: "Chai & Lassi Bar",
      position_x: 860,
      position_y: 280,
      width: 260,
      height: 80,
    },
    {
      space_id: mainDining.id,
      branch_id: branch.id,
      organization_id: org.id,
      kind: "entrance",
      label: "Entrance",
      position_x: 520,
      position_y: 620,
      width: 140,
      height: 80,
    },
  ]);

  const SHORT_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
  const usedShortCodes = new Set<string>();
  const nextShortCode = () => {
    for (;;) {
      let code = "";
      for (let i = 0; i < 5; i++) {
        code += SHORT_CODE_ALPHABET[Math.floor(Math.random() * SHORT_CODE_ALPHABET.length)];
      }
      if (!usedShortCodes.has(code)) {
        usedShortCodes.add(code);
        return code;
      }
    }
  };

  for (const t of tableConfigs) {
    await db.insert(schema.tables).values({
      branch_id: branch.id,
      organization_id: org.id,
      number: t.number,
      capacity: t.capacity,
      space_id: t.space_id,
      shape: t.shape,
      position_x: t.position_x,
      position_y: t.position_y,
      qr_code: `demo-main-T${t.number}-${Date.now().toString(36)}${t.number}`,
      short_code: nextShortCode(),
      status: "available",
    });
  }

  console.log(`✅ ${tableConfigs.length} tables created (Main Dining: 6, Patio: 4, Family Booths: 4)`);

  // 8. Create loyalty program
  const [program] = await db
    .insert(schema.loyaltyPrograms)
    .values({
      organization_id: org.id,
      name: "Spice Rewards",
      points_per_currency_unit: 1,
      currency_per_point: 100,
    })
    .returning();

  await db.insert(schema.loyaltyTiers).values([
    { program_id: program.id, name: "Bronze", min_points: 0, multiplier: 100, benefits: {} },
    { program_id: program.id, name: "Silver", min_points: 500, multiplier: 150, benefits: { freeDelivery: true } },
    { program_id: program.id, name: "Gold", min_points: 2000, multiplier: 200, benefits: { freeDelivery: true, prioritySeating: true } },
  ]);

  console.log("✅ Loyalty program created with 3 tiers");

  // 9. Create inventory categories and items
  const [invCat] = await db
    .insert(schema.inventoryCategories)
    .values({ branch_id: branch.id, organization_id: org.id, name: "Core Kitchen Ingredients" })
    .returning();

  const inventoryItemsData = [
    { name: "Aged Basmati Rice", unit: "lb", current_stock: "120.000", min_stock: "25.000", cost_per_unit: 185 },
    { name: "Halal Chicken (Bone-in & Boneless)", unit: "lb", current_stock: "95.000", min_stock: "20.000", cost_per_unit: 325 },
    { name: "Goat / Mutton", unit: "lb", current_stock: "55.000", min_stock: "15.000", cost_per_unit: 750 },
    { name: "Ground Beef (Seekh Mix)", unit: "lb", current_stock: "40.000", min_stock: "10.000", cost_per_unit: 490 },
    { name: "Clarified Butter (Ghee)", unit: "lb", current_stock: "25.000", min_stock: "6.000", cost_per_unit: 650 },
    { name: "Whole Yogurt & Cream", unit: "lb", current_stock: "35.000", min_stock: "8.000", cost_per_unit: 220 },
    { name: "Tandoor All-Purpose Flour", unit: "lb", current_stock: "100.000", min_stock: "20.000", cost_per_unit: 95 },
    { name: "Whole Spices & Saffron Mix", unit: "lb", current_stock: "12.000", min_stock: "3.000", cost_per_unit: 1400 },
  ];

  for (const item of inventoryItemsData) {
    await db.insert(schema.inventoryItems).values({
      branch_id: branch.id,
      organization_id: org.id,
      category_id: invCat.id,
      ...item,
    });
  }

  console.log(`✅ ${inventoryItemsData.length} inventory items created`);

  // 10. Create Catering Masters (packages, caterers/vendors, venues) & sample event contracts
  const firstMenuItem = await db
    .select({ id: schema.menuItems.id, name: schema.menuItems.name, price: schema.menuItems.price })
    .from(schema.menuItems)
    .where(eq(schema.menuItems.branch_id, branch.id))
    .limit(4);

  const [pkgRoyal, pkgBbq, pkgExec] = await db
    .insert(schema.cateringPackages)
    .values([
      {
        organization_id: org.id,
        branch_id: branch.id,
        name: "Royal Mughlai Wedding Package",
        service_style: "full_theka",
        description: "Full-service wedding catering with live charcoal grill, tandoor naan, copper degs, chafing dishes, and uniformed buffet attendants.",
        price_per_guest_cents: 4200,
        min_guests: 100,
        setup_fee_cents: 50000,
        service_charge_cents: 45000,
        items: [
          { name: "Chicken Dum Biryani (Full Catering Pan)", categoryLabel: "Biryani & Rice", unitLabel: "pan", quantity: 3, unitPriceCents: 0 },
          { name: "Mutton Qorma & Haleem Station", categoryLabel: "Main Curries", unitLabel: "chafing tray", quantity: 6, unitPriceCents: 0 },
          { name: "Live Beef Seekh Kabab & Chicken Tikka Grill", categoryLabel: "BBQ & Tandoor", unitLabel: "station", quantity: 1, unitPriceCents: 0 },
          { name: "Live Tandoori Garlic Naan & Roti", categoryLabel: "Breads", unitLabel: "station", quantity: 1, unitPriceCents: 0 },
          { name: "Kashmiri Pink Chai & Gulab Jamun", categoryLabel: "Desserts & Chai", unitLabel: "service", quantity: 1, unitPriceCents: 0 },
        ],
        is_active: true,
      },
      {
        organization_id: org.id,
        branch_id: branch.id,
        name: "Live Charcoal BBQ & Tandoor Package",
        service_style: "live_bbq_tandoor",
        description: "On-site live charcoal pit and portable clay tandoor with skewers grilled fresh per batch.",
        price_per_guest_cents: 3400,
        min_guests: 60,
        setup_fee_cents: 35000,
        service_charge_cents: 25000,
        items: [
          { name: "Live Charcoal Seekh Kabab & Malai Boti Grill", categoryLabel: "BBQ & Tandoor", unitLabel: "station", quantity: 1, unitPriceCents: 0 },
          { name: "Chicken Tikka Boti Platter Trays", categoryLabel: "BBQ & Tandoor", unitLabel: "tray", quantity: 4, unitPriceCents: 0 },
          { name: "Live Fresh Tandoori Naan & Mint Raita", categoryLabel: "Breads", unitLabel: "station", quantity: 1, unitPriceCents: 0 },
        ],
        is_active: true,
      },
      {
        organization_id: org.id,
        branch_id: branch.id,
        name: "Executive Desi Buffet",
        service_style: "buffet_setup",
        description: "Turnkey corporate and family banquet buffet with insulated chafers, serving spoons, and cleanup.",
        price_per_guest_cents: 2800,
        min_guests: 40,
        setup_fee_cents: 15000,
        service_charge_cents: 12000,
        items: [
          { name: "Chicken Dum Biryani (Full Tray)", categoryLabel: "Biryani & Rice", unitLabel: "tray", quantity: 4, unitPriceCents: 0 },
          { name: "Butter Chicken / Karahi Tray", categoryLabel: "Main Curries", unitLabel: "tray", quantity: 4, unitPriceCents: 0 },
          { name: "Assorted Garlic & Butter Naan", categoryLabel: "Breads", unitLabel: "tray", quantity: 4, unitPriceCents: 0 },
          { name: "Mango Lassi & Chai Dispenser", categoryLabel: "Desserts & Chai", unitLabel: "jug", quantity: 4, unitPriceCents: 0 },
        ],
        is_active: true,
      },
    ])
    .returning();

  await db.insert(schema.cateringVendors).values([
    {
      organization_id: org.id,
      branch_id: branch.id,
      name: "Ustad Bilal Biryani & Deg Crew",
      specialty: "biryani_deg",
      contact_name: "Ustad Bilal",
      phone: "(732) 555-0141",
      email: "bilal.deg@example.com",
      default_rate_cents: 65000,
      rate_type: "per_event",
      notes: "Brings 3x copper dum degs, high-output propane burners, and serving ladles.",
      is_active: true,
    },
    {
      organization_id: org.id,
      branch_id: branch.id,
      name: "Saffron Charcoal BBQ & Seekh Pitmasters",
      specialty: "live_bbq",
      contact_name: "Usman Khan",
      phone: "(732) 555-0162",
      email: "usman.bbq@example.com",
      default_rate_cents: 55000,
      rate_type: "per_event",
      notes: "2-person live charcoal grill team with twin steel mangaal pits and lump charcoal.",
      is_active: true,
    },
    {
      organization_id: org.id,
      branch_id: branch.id,
      name: "Lahore Clay Tandoor & Naan Team",
      specialty: "tandoor",
      contact_name: "Rashid Ali",
      phone: "(732) 555-0175",
      default_rate_cents: 45000,
      rate_type: "per_event",
      notes: "Portable clay tandoor oven + LPG cylinders + fresh garlic/roghani naan service.",
      is_active: true,
    },
    {
      organization_id: org.id,
      branch_id: branch.id,
      name: "Garden State Banquet Chafers & Rentals",
      specialty: "rentals_equipment",
      contact_name: "Harpreet Singh",
      phone: "(732) 555-0180",
      email: "rentals@gardenstatebanquet.example.com",
      default_rate_cents: 30000,
      rate_type: "per_event",
      notes: "Heavy-duty roll-top chafers, linens, banquet tables, and hot-box transporters.",
      is_active: true,
    },
  ]);

  const [venueRoyal, venueMetro] = await db
    .insert(schema.cateringVenues)
    .values([
      {
        organization_id: org.id,
        branch_id: branch.id,
        name: "Royal Ballroom (Edison, NJ)",
        address: "1840 Oak Tree Rd, Edison, NJ 08820",
        max_capacity: 450,
        contact_name: "Imran Siddiqui",
        contact_phone: "(732) 555-0102",
        outdoor_grill_allowed: true,
        notes: "Rear freight dock open at 2:30 PM. Outdoor tented patio cleared for live charcoal BBQ & tandoor.",
        is_active: true,
      },
      {
        organization_id: org.id,
        branch_id: branch.id,
        name: "Metro Health Conference Atrium",
        address: "420 Wood Ave S, Iselin, NJ 08830",
        max_capacity: 180,
        contact_name: "Priya Sharma",
        contact_phone: "(732) 555-0188",
        outdoor_grill_allowed: false,
        notes: "Corporate atrium on 2nd floor; service elevator required. Chafing dishes & sternos only.",
        is_active: true,
      },
      {
        organization_id: org.id,
        branch_id: branch.id,
        name: "On-Site Main Dining & Patio (Spice & Charcoal Grill)",
        address: "1625 Oak Tree Rd, Edison, NJ 08820",
        max_capacity: 120,
        contact_name: "Branch Manager",
        contact_phone: "(732) 555-0199",
        outdoor_grill_allowed: true,
        notes: "In-house buyout / private dining with direct kitchen pass and outdoor charcoal patio.",
        is_active: true,
      },
    ])
    .returning();

  const walimaDate = new Date(Date.now() + 9 * 86_400_000);
  const corpDate = new Date(Date.now() + 3 * 86_400_000);

  const [ev1] = await db
    .insert(schema.events)
    .values({
      organization_id: org.id,
      branch_id: branch.id,
      package_id: pkgRoyal.id,
      venue_id: venueRoyal.id,
      event_number: "EVT-WAL-0101",
      title: "Ahmed & Fatima Walima Reception",
      event_type: "walima",
      status: "confirmed",
      event_date: walimaDate,
      guest_count: 250,
      venue_name: "Royal Ballroom (Edison, NJ)",
      venue_address: "1840 Oak Tree Rd, Edison, NJ 08820",
      service_style: "full_theka",
      host_name: "Tariq Ahmed",
      host_phone: "(732) 555-0194",
      host_email: "tariq.ahmed@example.com",
      package_name: "Royal Mughlai Wedding Package",
      price_per_guest_cents: 4200,
      setup_fee_cents: 50000,
      service_charge_cents: 45000,
      discount_cents: 0,
      tax_cents: 94463,
      total_cents: 1239463,
      deposit_due_cents: 400000,
      paid_cents: 400000,
      staff_assigned: [
        { name: "Chef Bilal", role: "Head Biryani & Deg Ustaz", phone: "(732) 555-0141" },
        { name: "Usman Khan", role: "Live Charcoal BBQ Pitmaster", phone: "(732) 555-0162" },
        { name: "Rashid Ali", role: "Tandoor Naan Master" },
      ],
      equipment_checklist: [
        { label: "6x Chafing dishes & sternos", done: true },
        { label: "3x Copper Dum Biryani Degs", done: true },
        { label: "Live Charcoal Seekh Kabab Grill", done: false },
        { label: "Portable Clay Tandoor + LPG", done: false },
        { label: "300x Banquet plates & cutlery", done: true },
      ],
      dietary_notes: "100% Zabiha Halal. Nut-free Gulab Jamun tray for VIP table.",
      notes: "Load-in at 3:00 PM; live Tandoor & BBQ setup starts 5:30 PM; dinner service 7:30 PM.",
    })
    .returning();

  await db.insert(schema.eventPayments).values({
    event_id: ev1.id,
    organization_id: org.id,
    amount_cents: 400000,
    method: "zelle",
    milestone: "deposit",
    reference: "ZELLE-994821",
    notes: "Initial booking retainer received",
  });

  if (firstMenuItem.length > 0) {
    await db.insert(schema.eventMenuItems).values(
      firstMenuItem.map((m, i) => ({
        event_id: ev1.id,
        menu_item_id: m.id,
        name: `${m.name} (Catering Batch)`,
        category_label: i % 2 === 0 ? "Biryani & Curries" : "Charcoal BBQ",
        unit_label: "full tray",
        quantity: 6,
        unit_price_cents: 0,
        total_cents: 0,
        prep_notes: "250-guest wedding banquet batch",
      })),
    );
  }

  await db.insert(schema.events).values({
    organization_id: org.id,
    branch_id: branch.id,
    package_id: pkgExec.id,
    venue_id: venueMetro.id,
    event_number: "EVT-CORP-0102",
    title: "Metro Health Diwali & Desi Feast",
    event_type: "corporate",
    status: "quoted",
    event_date: corpDate,
    guest_count: 80,
    venue_name: "Metro Health Conference Atrium",
    venue_address: "420 Wood Ave S, Iselin, NJ 08830",
    service_style: "buffet_setup",
    host_name: "Priya Sharma",
    host_phone: "(732) 555-0188",
    package_name: "Executive Desi Buffet",
    price_per_guest_cents: 2800,
    setup_fee_cents: 15000,
    service_charge_cents: 12000,
    discount_cents: 0,
    tax_cents: 20708,
    total_cents: 271708,
    deposit_due_cents: 85000,
    paid_cents: 0,
    staff_assigned: [{ name: "Samir Patel", role: "Buffet Captain" }],
    equipment_checklist: [
      { label: "Chafing dishes & sternos", done: false },
      { label: "Plates, cups, napkins & cutlery", done: false },
    ],
    dietary_notes: "Vegetarian Paneer Tikka & Dal Makhani kept on separate buffet table.",
    notes: "Lunch setup by 11:30 AM.",
  });

  console.log(
    `✅ Catering Masters seeded (3 packages, 4 caterers/vendors, 3 venues) & 2 event contracts created (${pkgBbq.name})`,
  );

  console.log("\n🎉 Seed completed!");
  console.log("\n📋 Login credentials:");
  console.log("   Admin:    admin@restai.pe / admin12345");
  console.log("   Manager:  gerente@restai.pe / gerente123");
  console.log("   Cashier:  cajero@restai.pe / cajero1234");
  console.log("   Waiter:   mesero@restai.pe / mesero1234");
  console.log("   Kitchen:  cocina@restai.pe / cocina1234");

  process.exit(0);
}

whenDbReady()
  .then(seed)
  .catch((err) => {
    console.error("❌ Seed failed:", err);
    process.exit(1);
  });
