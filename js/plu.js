// Produce codes (PLUs) used on stickers across the USA: code, produce, variety. Checked against public lists.
// A leading 9 means organic. The app also remembers codes you teach it by filling in the fruit yourself.
const PLU = (() => {
  const LIST = `
3000 Apple Alkmene|3001 Apple Aurora|3010 Apple Cripps Red|3027 Orange Shamouti|3038 Passion fruit Granadilla|3039 Gooseberry|3040 Dragon fruit Red|3041 Rambutan|3042 Mangosteen|3045 Date Fresh|3066 Apple Cameo|3069 Apple Gravenstein
3070 Apple Gravenstein|3072 Apple Lady|3073 Apple Macoun|3074 Apple Rhode Island Greening|3080 Avocado Pinkerton|3107 Orange Navel|3108 Orange Valencia|3109 Orange Seville|3110 Orange Cara Cara|3111 Papaya Red|3112 Papaya Meridol|3113 Peach Donut
3116 Peach Yellow|3118 Pear Starkrimson|3119 Bell pepper Green|3120 Bell pepper Green|3121 Bell pepper Orange|3122 Bell pepper White|3123 Bell pepper Brown|3125 Pepper Habanero|3127 Pomegranate|3129 Pummelo Red|3144 Mandarin Fallglo|3279 Kiwi Golden
3283 Apple Honeycrisp|3284 Apple Red Delicious|3286 Onion Red Italian|3287 Plantain Hawaiian|3293 Apple Jazz|3294 Apple Jazz|3301 Apple Cripps Red|3302 Apricot|3421 Watermelon Mini seedless|3423 Tomato Heirloom|3424 Carrot Purple|3438 Apple Ambrosia
3507 Apple Cosmic Crisp|3603 Apple SweeTango|3616 Apple Envy|3617 Lemon Seedless|4011 Banana|4012 Orange Navel|4013 Orange Navel|4014 Orange Valencia|4015 Apple Red Delicious|4016 Apple Red Delicious|4017 Apple Granny Smith|4018 Apple Granny Smith
4020 Apple Golden Delicious|4021 Apple Golden Delicious|4022 Grape White seedless|4023 Grape Red seedless|4024 Pear Bartlett|4025 Pear Anjou|4026 Pear Bosc|4028 Strawberry|4029 Pineapple|4030 Kiwi|4031 Watermelon|4032 Watermelon Red seedless
4033 Lemon|4034 Honeydew|4035 Nectarine Yellow|4036 Nectarine Yellow|4037 Peach Yellow|4038 Peach Yellow|4039 Plum Black|4040 Plum Black|4041 Plum Red|4042 Plum Red|4043 Peach Yellow|4044 Peach Yellow
4045 Cherry|4046 Avocado Hass|4047 Grapefruit Ruby|4048 Lime|4049 Cantaloupe|4050 Cantaloupe|4051 Mango Red|4052 Papaya|4053 Lemon|4054 Raspberry Red|4055 Mandarin|4056 Grape Blue Black seedless
4060 Broccoli|4061 Lettuce Iceberg|4062 Cucumber|4063 Tomato|4064 Tomato|4065 Bell pepper Green|4066 Beans Green|4067 Squash Zucchini|4068 Onion Green|4069 Cabbage Green|4070 Celery|4071 Celery
4072 Potato Russet|4073 Potato Red|4074 Sweet potato|4075 Lettuce Red leaf|4076 Lettuce Green leaf|4077 Corn White|4078 Corn Yellow|4079 Cauliflower|4080 Asparagus|4081 Eggplant|4082 Onion Red|4083 Potato White
4084 Artichoke|4085 Mushroom|4086 Squash Yellow zucchini|4087 Tomato Roma|4088 Bell pepper Red|4089 Radish|4090 Spinach|4091 Sweet potato|4092 Snow peas|4093 Onion Yellow|4094 Carrot|4098 Apple Akane
4099 Apple Akane|4101 Apple Braeburn|4103 Apple Braeburn|4104 Apple Cortland|4106 Apple Cortland|4128 Apple Pink Lady|4129 Apple Fuji|4130 Apple Pink Lady|4131 Apple Fuji|4132 Apple Gala|4133 Apple Gala|4134 Apple Gala
4135 Apple Gala|4136 Apple Golden Delicious|4137 Apple Golden Delicious|4138 Apple Granny Smith|4139 Apple Granny Smith|4141 Apple Jonamac|4142 Apple Idared|4144 Apple Jonagold|4145 Apple Jonagold|4146 Apple Jonagold|4147 Apple Jonathan|4152 Apple McIntosh
4153 Apple McIntosh|4154 Apple McIntosh|4157 Apple Paulared|4158 Apple Gravenstein|4167 Apple Red Delicious|4168 Apple Red Delicious|4172 Apple Rome|4173 Apple Royal Gala|4174 Apple Royal Gala|4218 Apricot|4221 Avocado Green|4222 Avocado Green
4223 Avocado Green|4224 Avocado Green|4225 Avocado Hass|4226 Avocado Cocktail|4229 Banana Burro|4230 Banana Dominique|4231 Banana Green|4232 Banana Leaves|4233 Banana Manzano|4234 Banana Nino|4235 Plantain|4236 Banana Red
4239 Blackberry|4240 Blueberry|4247 Strawberry|4254 Breadfruit|4256 Star fruit|4257 Cherimoya|4260 Coconut|4261 Coconut Husked|4265 Feijoa|4266 Fig Black|4267 Fig Brown|4268 Fig White Green
4270 Grape Champagne|4272 Grape Concord|4273 Grape Red globe|4279 Pummelo|4280 Grapefruit Ruby|4281 Grapefruit Ruby|4282 Grapefruit Ruby|4286 Grapefruit Deep red|4287 Grapefruit Deep red|4288 Grapefruit Deep red|4289 Grapefruit Deep red|4290 Grapefruit White
4291 Grapefruit White|4292 Grapefruit White|4299 Guava|4302 Kiwano|4303 Kumquat|4305 Lime Key|4306 Lime|4307 Longan|4308 Loquat|4309 Lychee|4310 Mamey|4311 Mango Green
4312 Mango Yellow|4317 Melon Canary|4318 Cantaloupe|4319 Cantaloupe|4320 Melon Casaba|4326 Melon Galia|4327 Melon Orange flesh|4329 Honeydew|4332 Melon Muskmelon|4340 Watermelon Yellow|4341 Watermelon Yellow|4381 Orange Blood
4382 Orange Juice|4383 Tangelo Minneola|4384 Orange Navel|4385 Orange Navel|4386 Orange Temple|4387 Orange Temple|4388 Orange Valencia|4394 Papaya|4395 Papaya Green|4397 Passion fruit Purple|4399 Peach Indian|4400 Peach White
4401 Peach White|4402 Peach Yellow|4403 Peach Yellow|4406 Pear Asian|4407 Pear Asian|4408 Pear Asian|4409 Pear Bartlett|4410 Pear Bartlett Red|4411 Pear Bosc|4413 Pear Bosc|4414 Pear Comice|4415 Pear Red
4416 Pear Anjou|4417 Pear Anjou Red|4418 Pear Forelle|4422 Pear Seckel|4427 Persimmon|4428 Persimmon Fuyu|4430 Pineapple|4431 Pineapple|4434 Plum Green|4435 Plum Green|4436 Plum Italian prune|4442 Plum Yellow
4445 Pomegranate|4447 Quince|4448 Tamarind|4449 Tangerine Sunburst|4450 Clementine|4451 Tangerine Dancy|4453 Mandarin Honey|4454 Mandarin Kinnow|4455 Mandarin Royal|4456 Tangelo|4459 Tangelo Jamaican|4516 Artichoke
4519 Artichoke Baby|4521 Asparagus|4536 Bean sprouts|4539 Beets|4550 Brussels sprouts|4552 Cabbage Napa|4554 Cabbage Red|4562 Carrot Loose|4572 Cauliflower|4575 Celery|4590 Corn Bi-color|4593 Cucumber English
4596 Cucumber Pickling|4599 Eggplant Baby|4608 Garlic|4609 Garlic Elephant|4612 Ginger|4626 Jicama|4627 Kale|4629 Leek|4640 Lettuce Romaine|4650 Mushroom Portabella|4655 Okra|4663 Onion White
4664 Tomato On the vine|4665 Onion Yellow|4672 Parsnip|4677 Pepper Anaheim|4680 Bell pepper Yellow|4681 Bell pepper Green|4682 Bell pepper Orange|4687 Pepper Cubanelle|4688 Bell pepper Red|4689 Bell pepper Yellow|4691 Pepper Hot mixed|4693 Pepper Jalapeño
4705 Pepper Poblano|4709 Pepper Serrano|4727 Potato Yellow|4735 Pumpkin|4739 Radish Black|4745 Rhubarb|4750 Squash Acorn|4756 Squash Baby zucchini|4758 Squash Buttercup|4759 Butternut squash|4761 Squash Chayote|4770 Avocado Hass
4776 Squash Spaghetti|4778 Tomato Yellow|4784 Squash Yellow crookneck|4796 Tomato Cherry|4797 Tomato Cherry Yellow|4798 Tomato Greenhouse|4799 Tomato Greenhouse|4805 Tomato Vine ripe|4812 Turnip|4816 Sweet potato|4817 Sweet potato|4819 Yuca root
4889 Cilantro|4957 Grape Blue Black|4958 Lemon Meyer|4959 Mango`;
  const map = new Map(LIST.trim().split(/[|\n]/).map(r => { const [, code, rest] = r.match(/^(\d{4}) (.+)$/); return [code, rest]; }));
  const TWO = ['Dragon fruit', 'Passion fruit', 'Star fruit', 'Bell pepper', 'Sweet potato', 'Snow peas', 'Brussels sprouts', 'Bean sprouts', 'Butternut squash', 'Prickly pear', 'Yuca root'];
  // '94011' -> { code, organic, fruit, variety }
  function look(text) {
    const m = String(text).match(/^(9?)([34]\d{3})$/); if (!m) return null;
    const n = map.get(m[2]); if (!n) return { organic: !!m[1], base: m[2] };
    const fruit = TWO.find(t => n.startsWith(t)) || n.split(' ')[0];
    return { organic: !!m[1], base: m[2], fruit, variety: n.slice(fruit.length).trim() };
  }
  const produce = [...new Set([...map.values()].map(n => TWO.find(t => n.startsWith(t)) || n.split(' ')[0]))];
  return { look, produce };
})();
if (typeof window !== 'undefined') window.PLU = PLU;
