import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRegistrationDraft, readRegistrationDraft, saveRegistrationDraft, REGISTRATION_DRAFT_TTL, REGISTRATION_DRAFT_KEY } from '../src/account/registration-draft';
const store = () => { const data = new Map<string,string>(); return { getItem: (k:string) => data.get(k)||null, setItem:(k:string,v:string) => {data.set(k,v);}, removeItem:(k:string)=>{data.delete(k);} }; };
test('registration continuation whitelists contact/home without booking/payment credentials', () => {
  const draft = createRegistrationDraft({ name:'Anna Example',email:'Anna@example.test',phone:'+41000000000',address:'Beispielstrasse 7a',postalCode:'8200',city:'Schaffhausen', password:'never',publicToken:'never',bank:'never' } as any, {service:'endOfTenancy',rooms:3.5,areaM2:80,bathrooms:1,propertyType:'apartment'} as any, 'es')!;
  assert.equal(draft.property.street,'Beispielstrasse'); assert.equal(draft.property.number,'7a'); assert.equal(draft.property.favoriteService,'moveout'); assert.equal(draft.email,'anna@example.test');
  const s=store(); assert.equal(saveRegistrationDraft(draft,s,100),true); assert.deepEqual(readRegistrationDraft(s,101),draft);
  assert.doesNotMatch(s.getItem(REGISTRATION_DRAFT_KEY)!,/password|publicToken|bank|never/);
});
test('draft expiry does not extend on reads and malformed or future timestamps are removed',()=>{
  const s=store(),d=createRegistrationDraft({email:'anna@example.test'},undefined,'fr')!; saveRegistrationDraft(d,s,100);
  assert.ok(readRegistrationDraft(s,200)); assert.equal(readRegistrationDraft(s,100+REGISTRATION_DRAFT_TTL),null); assert.equal(s.getItem(REGISTRATION_DRAFT_KEY),null);
  saveRegistrationDraft(d,s,500); assert.equal(readRegistrationDraft(s,499),null);
  s.setItem(REGISTRATION_DRAFT_KEY,'{}'); assert.equal(readRegistrationDraft(s,100),null);
});
test('blocked storage does not break registration and unknown home facts stay unset',()=>{
  const d=createRegistrationDraft({email:'anna@example.test',address:'An address without number'},undefined,'zz')!;
  assert.equal(d.locale,'de');assert.equal(d.property.number,'');assert.equal(d.property.rooms,0);assert.equal(d.property.areaM2,0);
  assert.equal(saveRegistrationDraft(d,null),false);assert.equal(readRegistrationDraft({getItem(){throw Error();},setItem(){throw Error();},removeItem(){throw Error();}}),null);
});
