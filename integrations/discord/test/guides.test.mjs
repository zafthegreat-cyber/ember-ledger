import test from 'node:test';
import assert from 'node:assert/strict';
import c from '../role-picker/guides.json' with {type:'json'};
import {createGuideHandler,guideReply,validateGuideConfig} from '../role-picker/guides.mjs';

const url=name=>`https://discord.com/channels/${c.guildId}/${c.channels[name]}`;
const archived=[url('app-help'),url('suggestions')];
const allRoles=Object.values(c.groups).flat().map(o=>o.roleId);

test('guide config names the support forums as well as the archived rooms',()=>{
 validateGuideConfig(c);
 assert.equal(c.channels['app-support'],'1566959377481728030');assert.equal(c.channels.proposals,'1566959382833528885');
 for(const name of ['app-support','proposals'])assert.equal(c.channelNames[c.channels[name]],name);
});
test('private command replies link to the forums, never to the archived rooms',()=>{
 for(const name of ['help','report','notifications','my-channels'])for(const roles of [[],allRoles]){
  const reply=JSON.stringify(guideReply(c,name,roles));
  for(const old of archived)assert.ok(!reply.includes(old),`${name} links to an archived room`);
 }
 const help=JSON.stringify(guideReply(c,'help')),rooms=JSON.stringify(guideReply(c,'my-channels'));
 for(const reply of [help,rooms])for(const name of ['app-support','proposals'])assert.ok(reply.includes(`[${name}](${url(name)})`));
 assert.equal(guideReply(c,'help').components[0].components.find(b=>b.label==='Get help').url,url('app-support'));
 assert.equal(guideReply(c,'notifications').components[0].components.find(b=>b.label==='Notification help').url,url('app-support'));
});
test('template buttons on the archived posts still answer in their own rooms only',async()=>{
 const handle=createGuideHandler(c);
 const press=(custom_id,channel_id)=>handle({type:3,application_id:c.applicationId,guild_id:c.guildId,channel_id,member:{user:{id:'1800000000000000001'},roles:[]},data:{custom_id,component_type:2},message:{author:{id:c.applicationId},components:[{components:[{custom_id}]}]}}).json();
 for(const [id,room] of [['c3:guide:bug:v1','app-help'],['c3:guide:suggestion:v1','suggestions']]){
  assert.match((await press(id,c.channels[room])).data.content,/Copy this outline/);
  assert.match((await press(id,c.channels['app-support'])).data.content,/matching help channel/);
 }
});
