import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import ProductCard from '../ProductCard';
import AddFoodToMealModal from '../AddFoodToMealModal';
import ScanConfirmBottomSheet from '../ScanConfirmBottomSheet';
import { GramProductDetails, NativeProductDetails, formatProductLabelNumber } from '../ProductLabelDetails';
import type { Food } from '../../types';
import type { NativeManualFoodLabelV1 } from '../../services/nativeManualFoodLabelsV1';

const food: Food = {
  id:'11111111-1111-4111-8111-111111111111', canonical_food_id:'11111111-1111-4111-8111-111111111111',
  name:'Творожный глазированный сырок ' + 'ДлинноеНазвание'.repeat(7), brand:'Марка ' + 'ДлиннаяМарка'.repeat(7),
  barcode:'0123456789012', calories:225.75, protein:8.25, fat:0, carbs:4.01, source:'user', createdAt:'', updatedAt:'',
};
const native: NativeManualFoodLabelV1 = {
  id:food.id,name:food.name,brand:food.brand!,basis:'PER_100_ML',unit:'ml',
  perBasis:{calories:'80.125',protein:'2.25',fat:'0.000',carbs:'15.4',fiber:null},
};
const check = (html:string) => {
  assert.ok(html.includes(food.name));
  assert.ok(html.includes(food.brand!));
  assert.match(html, /Марка:/);
  assert.ok(html.includes(food.barcode!));
  assert.doesNotMatch(html, /line-clamp-2|\btruncate\b/);
};
test('gram product cards and both add dialogs retain complete fields and explicit stored basis', () => {
  for(const html of [
    renderToStaticMarkup(<ProductCard food={food} onClick={()=>{}} onAddClick={()=>{}} />),
    renderToStaticMarkup(<AddFoodToMealModal food={food} isOpen onClose={()=>{}} onAdd={()=>{}} />),
    renderToStaticMarkup(<ScanConfirmBottomSheet food={food} isOpen onReject={()=>{}} onConfirm={async()=>{}} />),
  ]) {
    check(html);
    assert.ok(html.includes('КБЖУ на 100 г'));
    assert.ok(html.includes('225,75 ккал'));
    assert.ok(html.includes('Ж: 0 г'));
    assert.ok(html.includes('4,01 г'));
  }
});
test('native label shows original ml/portion values and barcode, without gram coercion', () => {
  for(const [label,basis] of [[native,'100 мл'],[{...native,basis:'PER_PORTION',unit:'portion'} as NativeManualFoodLabelV1,'1 порцию']] as const) {
    const html=renderToStaticMarkup(<NativeProductDetails label={label} barcode={food.barcode!}/>);
    check(html);
    assert.ok(html.includes(`КБЖУ на ${basis}`));
    assert.ok(html.includes('80,125 ккал'));
    assert.ok(html.includes('Ж: 0 г'));
    assert.ok(!html.includes('КБЖУ на 100 г'));
  }
});
test('unknown brand and barcode are not fabricated; decimals/zeros are not rounded away', () => {
  const html=renderToStaticMarkup(<GramProductDetails food={{...food,brand:' ',barcode:null}}/>);
  assert.doesNotMatch(html,/data-product-brand|data-product-barcode/);
  assert.equal(formatProductLabelNumber(0),'0');
  assert.equal(formatProductLabelNumber('0.000'),'0');
  assert.equal(formatProductLabelNumber('0.125'),'0,125');
  assert.equal(formatProductLabelNumber(null),'—');
  assert.equal(formatProductLabelNumber(''),'—');
});
