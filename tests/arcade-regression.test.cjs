const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function loadParser(file) {
  const html = fs.readFileSync(file, 'utf8');
  const context = vm.createContext({});
  // ARMatic's browser module uses DOM globals during initialization; evaluate
  // its standalone function declarations without running those UI side effects.
  const module = html.split('<script type="module">')[1].split('</script>')[0];
  const definitions = [];
  for (const match of module.matchAll(/^    (?:async )?function \w+\([^\n]*\)\s*\{[^\n]*$/gm)) {
    const head = match[0];
    if (head.trimEnd().endsWith('}')) {
      definitions.push(head);
    } else {
      const tail = module.slice(match.index + head.length);
      const end = tail.match(/^    }$/m);
      if (end) definitions.push(head + tail.slice(0,end.index + end[0].length));
    }
  }
  definitions.push(module.match(/^        function formatMoney\(value\)\{[\s\S]*?^    }$/m)[0]);
  vm.runInContext(definitions.join('\n'), context);
  return (expression, input) => {
    context.input = input;
    return JSON.parse(JSON.stringify(vm.runInContext(expression, context)));
  };
}

const run = loadParser(process.argv[2] || path.join(__dirname,'..','index.html'));
const contract = [
  'Food', 'Buffet 70 USD 56.29 Per Guest USD 3,940.00',
  'Food TOTAL: USD 3,940.00',
  'Gameplay', 'Topgolf Game Play 12 USD 175.00 Per Bay USD 2,100.00',
  'Gameplay TOTAL: USD 2,100.00',
  'Game Enhancement',
  'Live Leaderboard (per bay) Live Leaderboard Event Gameplay 12 USD 20.00 Per Bay 5:30 PM - 8:30 PM USD 240.00',
  'Arcade Game Play - 88 Credits Event Arcade Card 70 USD 20.00 Per Guest USD 1,400.00',
  'Game Enhancement TOTAL: USD 1,640.00',
  'Incentives', 'Gameplay Incentive 1 USD -630.00 USD -630.00',
  'Incentives TOTAL: USD -630.00',
  'Subtotal Taxes Service Charge Admin Fee Total Charges',
  'USD 7,050.00 USD 370.36 USD 709.20 USD 197.00 USD 8,326.56'
];
const screenshot = [
  'Beer 11 $93.89 $0.00 $93.89',
  'Food 2 $3,940.00 $15.49 $3,955.49',
  'Game Play 1 $1,710.00 $630.00 $2,340.00',
  'Liquor 27 $357.53 $0.00 $357.53',
  'N/A Bev 74 $212.45 $122.03 $334.48',
  'Wine 6 $81.94 $0.00 $81.94',
  'Admin Fee 1 $197.00 $0.00 $197.00',
  'Arcade 1 $1,400.00 $0.00 $1,400.00',
  'Total 123 $7,992.81 $767.52 $8,760.33',
].join('\n');
const csvRows = [
  ['Beer',93.89],['Food',3940],['Game Play',1710],['Liquor',357.53],
  ['N/A Bev',212.45],['Wine',81.94],['Admin Fee',197],['Arcade',1400]
].map(([category,netSales])=>({category,netSales}));

const f=run('extractFinancials(input,["Buffet"])',contract);
assert.equal(f.categories.Food,3940);
assert.equal(f.originalCategories.Gameplay,2340);
assert.equal(f.categories.Gameplay,1710);
assert.equal(f.incentiveAdjustments.Gameplay,630);
assert.equal(f.categories.Arcade,1400);
assert.equal(f.subtotal,7050);

for(const [expr,data] of [['parseToastSales(input.toast)',screenshot],['makeToastDataFromCsvRows(input.toast)',csvRows]]) {
  const result=run('(()=>{const toast='+expr+';const financial=extractFinancials(input.contract,["Buffet"]);return {toast,comparison:compareAdditionalRevenue(toast,financial,{tags:["Buffet"]})}})()', {toast:data,contract});
  assert.equal(result.toast.Arcade,1400);
  assert.equal(Math.round(result.toast.LBW*100),53336);
  assert.equal(result.comparison.total,745.81);
  assert.equal(result.comparison.subtotalCheck.pass,true);
  assert.deepEqual(result.comparison.items.map(item=>item.label),['LBW','NA']);
}

for(const label of ['Arcade','Arcade Game Play - 88 Credits','Event Arcade Card','Game Card Event Arcade']) {
  const financial=run('extractFinancials(input)',[
    'Game Enhancement','Live Leaderboard 1 USD 240.00 USD 240.00',
    label+' 2 USD 20.00 USD 40.00','Game Enhancement TOTAL: USD 280.00'
  ]);
  assert.equal(financial.categories.Arcade,40,label);
  assert.equal(financial.categories.Gameplay,240,label);
}

const variants=[
  ['Game Enhancement','Arcade Game Play - 88 Credits','Event Arcade Card 2 USD 20.00 USD 40.00','Game Enhancement TOTAL: USD 40.00'],
  ['Game Enhancement','Arcade Game Play - 88 Credits','Event 2 USD 20.00','Game Enhancement TOTAL: USD 40.00'],
  ['Arcade','Arcade Game Play 2 USD 20.00 USD 40.00','Arcade TOTAL: USD 40.00'],
  ['Arcade','Game Card 2 USD 20.00 USD 40.00','Arcade TOTAL: USD 40.00'],
  ['Retail','Event Arcade 2 USD 20.00 USD 40.00','Retail TOTAL: USD 40.00'],
  ['Game Enhancement','Arcade 2 USD 20.00 USD 40.00','Event Arcade Card','Game Enhancement TOTAL: USD 40.00'],
  ['Game Enhancement','Credit Card Event 2 USD 20.00 USD 40.00','Arcade Card','Game Enhancement TOTAL: USD 40.00'],
  ['Game Enhancement','Arcade Game Play 1 USD 20.00 USD 20.00','Arcade Game Play - 88 Credits','Event 1 USD 20.00 USD 20.00','Game Enhancement TOTAL: USD 40.00']
];
for(const lines of variants){
  const financial=run('extractFinancials(input)',lines);
  assert.equal(financial.categories.Arcade,40,lines.join(' | '));
  assert.equal(financial.categories.Gameplay,0);
  assert.equal(financial.categories.Retail,0);
}
const discount=run('extractFinancials(input)', [
  'Gameplay','Gameplay TOTAL: USD 100.00','Game Enhancement','Arcade 2 USD 20.00 USD 40.00',
  'Game Enhancement TOTAL: USD 40.00','Incentives','Arcade Game Play Incentive 1 USD -10.00 USD -10.00',
  'Incentives TOTAL: USD -10.00'
]);
assert.equal(discount.categories.Gameplay,100);
assert.equal(discount.originalCategories.Arcade,40);
assert.equal(discount.categories.Arcade,30);
assert.equal(discount.incentiveAdjustments.Arcade,10);

for(const actual of [0,1300,1500]) {
  const result=run('compareAdditionalRevenue(makeToastDataFromCsvRows(input.rows),extractFinancials(input.contract,["Buffet"]),{tags:["Buffet"]})',{
    contract, rows:[...csvRows.filter(row=>row.category!=='Arcade'),...(actual?[{category:'Arcade',netSales:actual}]:[])]
  });
  assert.equal(result.items.find(row=>row.label==='Arcade').additional,actual-1400);
  assert.equal(result.subtotalCheck.pass,true);
}
const actualOnly=run('compareAdditionalRevenue(makeToastDataFromCsvRows(input),extractFinancials([]),{})',[{category:'Arcade',netSales:50}]);
assert.equal(actualOnly.total,50);
assert.equal(actualOnly.subtotalCheck.pass,true);

const unreadable=run('parseToastSales(input)',screenshot.replace('Arcade 1 $1,400.00 $0.00 $1,400.00','Arcade 1 unreadable'));
assert.equal(unreadable.Arcade,0);
assert.equal(Math.round(unreadable.LBW*100),53336);
assert.equal(run('exportCategoryLabel("Arcade")',null),'ARCADE');
assert.equal(run('arClassName("Arcade")',null),'arcade');

// Existing categories, including gameplay/leaderboard incentives and
// parent-bucket splits, must remain unchanged on BEOs without Arcade.
const legacy=[
  ['Gameplay','Gameplay TOTAL: USD 500.00','Game Enhancement',
   'Live Leaderboard 2 USD 20.00 USD 40.00','Team Building 1 USD 100.00 USD 100.00',
   'Game Enhancement TOTAL: USD 140.00','Incentives',
   'Gameplay Incentive 1 USD -60.00 USD -60.00','Incentives TOTAL: USD -60.00'],
  ['Limited Inventory','Coach Instruction 1 USD 300.00 USD 300.00',
   'Digital Media 1 USD 50.00 USD 50.00','Equipment 1 USD 80.00 USD 80.00',
   'Limited Inventory TOTAL: USD 430.00','Event Space Rental',
   'Room Rental 1 USD 200.00 USD 200.00','Event Space Rental TOTAL: USD 200.00',
   'Incentives','Event Room Rental 1 USD -25.00 USD -25.00',
   'Digital Media Incentive 1 USD -10.00 USD -10.00','Incentives TOTAL: USD -35.00'],
  ['Food','F&B Minimum 1 USD 150.00 USD 150.00','Food TOTAL: USD 150.00',
   'Charges & Fees','Rescheduling Fee Event Fees 1 USD 40.00 USD 40.00',
   'Charges & Fees TOTAL: USD 40.00'],
];
const a=run('extractFinancials(input)',legacy[0]);
assert.equal(a.categories.Gameplay,480);
assert.equal(a.categories.Labor,100);
const b=run('extractFinancials(input)',legacy[1]);
assert.equal(b.categories.Coach,300);
assert.equal(b.categories['Equipment Rental'],80);
assert.equal(b.categories['Digital Media'],40);
assert.equal(b.categories['Space Rental'],175);
const c=run('extractFinancials(input)',legacy[2]);
assert.equal(c.categories['F&B Minimum'],150);
assert.equal(c.categories['Events Fees'],40);
for(const lines of legacy)assert.equal(run('extractFinancials(input)',lines).categories.Arcade,0);

if(process.env.BASELINE){
  const old=loadParser(process.env.BASELINE);
  const normalize=x=>{
    // The new zero-valued category does not change non-Arcade results.
    for(const key of ['categories','originalCategories'])delete x[key].Arcade;
    return x;
  };
  for(const lines of legacy){
    assert.deepEqual(normalize(run('extractFinancials(input)',lines)),old('extractFinancials(input)',lines));
  }
}

console.log('Arcade and existing-category regression checks passed.');

// Dietary food placeholders have a literal N/A Toast item name, not an NA
// beverage sale. Reproduce the 3F Construction BEO from the provided images.
const dietaryContract=[
  'Gameplay','Gameplay TOTAL: USD 840.00',
  'Beverages','Fountain Drinks Event N/A Bev 28 USD 0.00 USD 0.00',
  'Beverages TOTAL: USD 0.00',
  'Food',
  'Taste of Topgolf - Choose 6 Taste of Event Food 27 USD 40.00 Per Guest USD 1,080.00',
  'Texas Brisket Slider - Upgrade Option Texas Event Food 27 USD 1.00 Per Guest USD 27.00',
  'All-American Sliders - additional item All- Event Food 27 USD 8.00 Per Guest USD 216.00',
  'Hawaiian Chicken Skewers - additional Hawaiian Event Food 27 USD 7.00 Per Guest USD 189.00',
  'Dietary Restriction - Guest will order Food N/A 1 USD 40.00 Per Guest USD 40.00',
  'meal upon arrival Placeholder',
  'Food TOTAL: USD 1,552.00',
  'Game Enhancement','Live Leaderboard (per bay) Live Event 5 USD 20.00 Per Bay USD 100.00',
  'Game Enhancement TOTAL: USD 100.00',
  'Subtotal Taxes Service Charge Admin Fee Total Charges',
  'USD 2,492.00 USD 145.89 USD 279.36 USD 77.60 USD 2,994.85'
];
const dietaryToast=[
  ['Food',1552],['Game Play',940],['Beer',646.67],['N/A Bev',60.88],['Admin Fee',77.60]
].map(([category,netSales])=>({category,netSales}));
const dietary=run('extractFinancials(input,["Buffet"])',dietaryContract);
assert.equal(dietary.categories.Food,1552);
assert.equal(dietary.categories.NA,0);
assert.equal(dietary.categories.Gameplay,940);
assert.equal(dietary.subtotal,2492);
const dietaryAR=run('compareAdditionalRevenue(makeToastDataFromCsvRows(input.rows),extractFinancials(input.contract,["Buffet"]),{tags:["Buffet"]})',{rows:dietaryToast,contract:dietaryContract});
assert.equal(dietaryAR.total,707.55);
assert.equal(dietaryAR.subtotalCheck.pass,true);
assert.deepEqual(dietaryAR.items.map(item=>item.label),['LBW','NA']);

// Dietary meals remain in the food section even with no beverage section,
// and other actual NA beverages are still split out.
for(const row of [
  'Dietary Restriction - Guest will order Food N/A 1 USD 40.00 USD 40.00',
  'Special Meal Food Placeholder N/A 1 USD 40.00 USD 40.00',
  'Special Meal Food N/A 1 USD 40.00 USD 40.00'
]){
  const lines=['Food','Buffet Event Food 1 USD 100.00 USD 100.00',row,
    'Soda Event N/A Bev 1 USD 20.00 USD 20.00','Food TOTAL: USD 160.00'];
  const f=run('extractFinancials(input)',lines);
  assert.equal(f.categories.Food,140,row);
  assert.equal(f.categories.NA,20,row);
}
const naControl=['Food','Soda Event N/A Bev 1 USD 25.00 USD 25.00','Food TOTAL: USD 25.00'];
const na=run('extractFinancials(input)',naControl);
assert.equal(na.categories.Food,0);
assert.equal(na.categories.NA,25);
const regularBeverages=['Beverages','Event N/A Bev 2 USD 10.00 USD 20.00',
  'Event LBW 1 USD 50.00 USD 50.00','Beverages TOTAL: USD 70.00'];
const beverages=run('extractFinancials(input)',regularBeverages);
assert.equal(beverages.categories.NA,20);
assert.equal(beverages.categories.Beverages,50);
const minimum=['Food','F&B Minimum 1 USD 150.00 USD 150.00','Food TOTAL: USD 150.00'];
assert.equal(run('extractFinancials(input,["Flex"])',minimum).categories['F&B Minimum'],150);

// Loading an older .armatic file corrects just the two affected buckets,
// keeps the Gameplay total unchanged and is idempotent.
const migrated=run(`(()=>{
  const f=extractFinancials(input,["Buffet"]);
  f.categories.Food=1512;
  f.originalCategories.Food=1512;
  const first=refreshDietaryFoodPlaceholderCategories(f,input,["Buffet"]);
  const second=refreshDietaryFoodPlaceholderCategories(f,input,["Buffet"]);
  return {f,first,second};
})()`,dietaryContract);
assert.equal(migrated.first,true);
assert.equal(migrated.second,false);
assert.deepEqual(migrated.f,dietary);

if(process.env.FOOD_BASELINE){
  const before=loadParser(process.env.FOOD_BASELINE);
  const previous=before('extractFinancials(input,["Buffet"])',dietaryContract);
  assert.equal(previous.categories.Food,1512); // Confirm the original bug.
  for(const lines of [...legacy,contract,naControl,regularBeverages,minimum,...variants]){
    assert.deepEqual(run('extractFinancials(input)',lines),before('extractFinancials(input)',lines));
  }
}
console.log('Dietary-placeholder, NA beverage, saved-session, and AR regression checks passed.');
