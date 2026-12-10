/* Shared between the browser (window.RELAY_CONTENT) and the server (require). */
(function(root){
const TAGS=['photography','video','UGC content','graphic design','branding','marketing strategy','social media','copywriting','web design','audience access','events','product testing','product samples','portfolio projects','testimonials','member discounts','paid work','mentoring'];
const INDUSTRIES=['fashion','accessories','beauty','food','education','tech','fitness','music','art'];
const EXCHANGE=['Product for content','Service for service','Skill for skill','Product for marketing support','Marketing support for audience access','Photography for design','Shared promotional campaign','Portfolio experience for services','Cash + non-cash mix'];
const ROLES={
 founder:{name:'Founder',color:'#ff8a6b',deep:'#d9441f',icon:'F',line:'I have a business and need customers',does:'Lists products, describes the target customer, creates collaboration offers and tracks the first 100 customers.'},
 creator:{name:'Content creator',color:'#ffd166',deep:'#e09b00',icon:'C',line:'I create content and want collaborations',does:'Films, photographs, designs and edits for real brands in exchange for products, services or agreed pay, and builds a portfolio.'},
 marketer:{name:'Marketer',color:'#8ecae6',deep:'#2b7fb0',icon:'M',line:'I have marketing skills',does:'Finds target customers, plans campaigns, connects creators and founders, and measures what worked.'},
 community:{name:'Community partner',color:'#b5e48c',deep:'#4e9a1e',icon:'P',line:'I manage a community or have an audience',does:'Shares relevant, voluntary offers, events and product tests with members. Never sells member data.'}
};
const MISSIONS=[
 {id:'m1',title:'First 5',goal:'Find five people willing to test your product.',kind:'manual',target:5,tip:'Offer a free sample to people who match your ideal customer, not just friends.'},
 {id:'m2',title:'First 10 customers',goal:'Get ten people to pay for your product.',kind:'customers',target:10,tip:'Ask every tester if they would buy at full price, and why or why not.'},
 {id:'m3',title:'5 honest testimonials',goal:'Collect five written or video reviews you can share.',kind:'manual',target:5,tip:'Ask a specific question: what problem did it solve for you?'},
 {id:'m4',title:'First community drop',goal:'Run one member-only offer with a community partner.',kind:'manual',target:1,tip:'Give the community its own code so you can count redemptions.'},
 {id:'m5',title:'First 25',goal:'Reach 25 paying customers.',kind:'customers',target:25,tip:'See which source brought the most buyers and do more of it.'},
 {id:'m6',title:'Halfway: 50',goal:'Reach 50 paying customers.',kind:'customers',target:50,tip:'Turn your best collaboration into a monthly one.'},
 {id:'m7',title:'First 100',goal:'Reach 100 paying customers.',kind:'customers',target:100,tip:'Write down what worked: it is your first growth playbook.'}
];
const QUIZ={
 basics:{title:'Which role fits you?',finder:true,qs:[
  {q:'It is Saturday and you have free time. What sounds most fun?',a:['Improving the thing I sell','Filming or designing something','Planning how to get a product noticed','Organising people or an event'],map:['founder','creator','marketer','community']},
  {q:'Friends usually ask you for help with…',a:['Business or side-hustle ideas','Photos, edits or visuals','Captions, posts and strategy','Introductions and group chats'],map:['founder','creator','marketer','community']},
  {q:'What do you already have to offer?',a:['A product or service','Creative skills and a camera','Marketing knowledge','Access to a group of people'],map:['founder','creator','marketer','community']},
  {q:'What would feel like a win this month?',a:['My first paying customers','A strong new portfolio piece','A campaign with real results','A great perk for my members'],map:['founder','creator','marketer','community']}
 ]},
 founder:{title:'Founder basics',qs:[
  {q:'Who should your first ten customers be?',a:['Everyone who might like it','People with the specific problem your product solves','Only friends and family'],c:1,e:'A narrow, specific customer is easier to find and convince. Friends are kind but rarely honest buyers.'},
  {q:'A creator offers three videos for a product. What do you agree on first?',a:['Nothing, just send the product','Deliverables, deadline and who may use the content where','Their follower count'],c:1,e:'RELAY agreements list contributions, deliverables, deadlines and content rights so nobody is surprised later.'},
  {q:'Which number matters most at the start?',a:['Likes on your posts','People who actually paid','Followers'],c:1,e:'Attention is nice, but the goal is paying customers. Track them from day one.'},
  {q:'Why give each partner their own discount code?',a:['It looks professional','To see which collaboration brought customers','Codes are required by law'],c:1,e:'A code per partner turns every sale into data: you learn which collaborations work.'},
  {q:'20 people tried your product and 2 bought. What next?',a:['Start paid ads straight away','Ask the 18 who did not buy why, then improve the offer','Give up'],c:1,e:'Early "no" answers are the cheapest research you will ever get.'}
 ]},
 creator:{title:'Creator basics',qs:[
  {q:'You have a small audience. What do founders value most?',a:['Follower count','Content quality and fit with their customers','Posting every day'],c:1,e:'On RELAY, follower count does not set your value. Useful, on-brand content does.'},
  {q:'Before filming, what must be clear?',a:['Who owns the content and where it can be posted','Your favourite camera','Nothing'],c:0,e:'Ownership and usage rights belong in the agreement before you start.'},
  {q:'The first two seconds of a UGC video should…',a:['Show the logo','Show the hook or the problem','Be silent'],c:1,e:'People decide almost instantly. Lead with the problem or a surprising moment.'},
  {q:'What makes a strong portfolio entry?',a:['Just the final video','The brief, your role, the result and any numbers','A long biography'],c:1,e:'Context shows future partners how you think, not only what you made.'},
  {q:'The founder asks for ten extra edits that were not agreed. You…',a:['Do them silently','Point to the agreement and suggest a counteroffer','Disappear'],c:1,e:'Counteroffers are built into RELAY. Being clear and polite protects both sides.'}
 ]},
 marketer:{title:'Marketer basics',qs:[
  {q:'What does ICP stand for?',a:['Internet content plan','Ideal customer profile','Instant conversion process'],c:1,e:'The ICP describes who buys: their problem, where they spend time and what they care about.'},
  {q:'A founder has zero budget. Best first channel?',a:['TV ads','Places where target customers already gather, like communities','Billboards'],c:1,e:'Go where buyers already are. Community partners are often the fastest route.'},
  {q:'200 people visited the page and 6 bought. Conversion rate?',a:['6%','3%','0.3%'],c:1,e:'6 ÷ 200 = 0.03, which is 3%.'},
  {q:'In an A/B test you should change…',a:['Everything at once','One thing at a time','Nothing'],c:1,e:'Change one thing so you know what caused the difference.'},
  {q:'Which campaign goal is best?',a:['Get famous','Get 10 paying students from the design club by 31 January','Post more'],c:1,e:'Specific, measurable and time-bound goals can be tracked and learned from.'}
 ]},
 community:{title:'Community partner basics',qs:[
  {q:'When should you share a partner offer with members?',a:['Always, partners asked','Only when it is relevant and valuable to members','Never'],c:1,e:'Your members trust you. Protect that trust before anything else.'},
  {q:'Which of these is never allowed on RELAY?',a:['Sharing a member-only code','Giving a partner your members’ contact list','Hosting an event together'],c:1,e:'RELAY never sells or shares private member information and does not allow mass unsolicited messages.'},
  {q:'Which format usually works best?',a:['Daily advert posts','An exclusive member perk or event','Messages in every group chat'],c:1,e:'Perks and events feel like a benefit, not an advert.'},
  {q:'Should you say a post is a partnership?',a:['Yes, be transparent','No','Only if asked'],c:0,e:'Disclosure keeps trust, and in many countries it is a legal requirement.'},
  {q:'How do you measure a collaboration?',a:['Count redemptions of the member code','Guess','Count likes'],c:0,e:'A dedicated code shows how many members actually used the offer.'}
 ]}
};
const BASICS=[
 ['What is an exchange of value?','Money is not the only thing with value. A product, a skill, a portfolio piece or access to an audience can be traded. Each side gives what it has and gets what it needs. Cash can be part of the mix if both agree.'],
 ['How does swiping work?','Swipe right (or tap ✓) to connect, left to pass, up to send a direct offer. When someone you connect with needs something you offer, you get a match and can send a proposal.'],
 ['How is the match % calculated?','RELAY compares what you need with what others offer and the other way round, plus industry, location, preferences and reliability. It is a hint, not a promise.'],
 ['Why sign a simple agreement?','It lists what each person gives and receives, deliverables, deadlines, content ownership and how to cancel. It is a template to prevent misunderstandings, not a legally reviewed contract.'],
 ['What is a growth mission?','A small, practical challenge like finding five testers. Small milestones add up to your first 100 customers. RELAY helps you work toward 100; it cannot guarantee sales.']
];
// The line printed on a person's badge when they have not written their own.
const BADGE={founder:'This is who builds the product',creator:'This is who makes the content',marketer:'This is who gets the word out',community:'This is who brings the crowd'};
const badgeLine=p=>p.headline||BADGE[p.role||(p.roles||[])[0]]||BADGE.founder;
const C={TAGS,INDUSTRIES,EXCHANGE,ROLES,MISSIONS,QUIZ,BASICS,BADGE,badgeLine};
if(typeof module!=='undefined'&&module.exports)module.exports=C;else root.RELAY_CONTENT=C;
})(typeof globalThis!=='undefined'?globalThis:this);
