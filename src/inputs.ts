// todo: unbind('ctrl+r,f5')
//       unbind('ctrl+r,f5', 'system,game')

type Key = string;
type StdKey = Key[][]
type KeyStatus = Record<string, boolean>[]
type Scope = string;
// eslint-disable-next-line @typescript-eslint/ban-types
type Fn = Function;
type Options = {
   scopes?: Scope | Scope[];
   split?: string | RegExp;
   modify?: string | RegExp;
   sequence?: string | RegExp;
   wildcard?: string;
   once?: boolean;
}
type NonNullableOptions = {
   [key in keyof Options]: NonNullable<Options[key]>;
}

type Bind = {
   
   key: StdKey;
   keyStatus: KeyStatus;
   scope: string;

   fn: Fn;
   unbind: Fn;
   
   once: boolean;
   lastPressed: number;

}
type Binds = Bind[]
interface BindArray extends Binds {
   unbind?: () => void;
}
type KeyMap = Record<string, string>
type ScopeClass = {
   active: boolean;
   binds: BindArray;
   keys: KeyMap;
};

declare interface INPUTS {
   
   (keys: Key | Key[], options: Scope | Scope[] | Options | Fn, fn?: Fn ): Bind | BindArray
   once(keys: Key | Key[], second: Scope | Scope[] | Options | Fn, third?: Fn ): Bind | BindArray

   init(): void;
   unbind(Bind?: Bind | BindArray | (Bind | BindArray)[], options?: Scope | Scope[] | Options): void;
   unbind(Key?: Key | Key[], options?: Scope | Scope[] | Options): void;

   analysisInput(first: Key | Key[], second: Scope | Scope[] | Options | Fn, third?: Fn ): {keys: Key[], options: NonNullableOptions, fn: Fn}
   splitAndTrim(value: string | string[], split?: string | RegExp): string[];
   standardizeKey(key: Key): Key;
   standardizeKeys(keys: Key | Key[], options?: Options): StdKey | StdKey[];
   
   sensitive: number;
   keys: Record<string, boolean>;
   scopes: Record<string, ScopeClass>;
   scope: Scope | Scope[];
   default: Required<Options>
   touch: boolean;
   mouses: number;
   mouse: {
      left: boolean;
      right: boolean;
      wheel: boolean;
      back: boolean;
      forward: boolean;
      x: number;
      y: number;
      offsetX: number;
      offsetY: number;
      clientX: number;
      clientY: number;
      pageX: number;
      pageY: number;
      screenX: number;
      screenY: number;
   }

   onkey(ev: KeyboardEvent): void;
   oninput(ev: KeyboardEvent | MouseEvent | TouchEvent | WheelEvent, input: string, input2?: string): void;
   onkeyup(ev: KeyboardEvent): void;
   onmousemove(ev: MouseEvent): void;
   onmouse(ev: MouseEvent): void;
   onmouseup(ev: MouseEvent): void;
   ontouch(ev: TouchEvent): void;
   onwheel(ev: WheelEvent): void;

   addScope(scope: Scope | Scope[], keys?: Key | Key[] | KeyMap, split?: string | RegExp): void;

   removeScope(scope: Scope | Scope[]): void;
   scopeOn(scope: Scope | Scope[]): void;
   scopeOff(scope: Scope | Scope[]): void;
   scopeToggle(scope: Scope | Scope[], state?: boolean): void;
   setScope(scope: Scope | Scope[]): void;
   getScope(): Scope[];

   removeScope(...scopes: Scope[]): void;
   scopeOn(...scopes: Scope[]): void;
   scopeOff(...scopes: Scope[]): void;
   scopeToggle(...scopes: Scope[]): void;
   setScope(...scopes: Scope[]): void;
   
};
 
let inputs = <INPUTS>(function(keys, options, fn) {

   let {analysisInput, standardizeKeys, sensitive, addScope} = inputs;
   let analysis = analysisInput(keys, options, fn);

   keys = analysis.keys;
   options = analysis.options;
   fn = <Function>analysis.fn;

   let {scopes, once} = options;

   let stdKeys = standardizeKeys(keys, options) as StdKey[]

   let binds: BindArray = [];

   (scopes as Scope[]).forEach(scopeName => {

      if (!inputs.scopes[scopeName]) addScope(scopeName);
      let scope = inputs.scopes[scopeName];
      
      stdKeys.forEach((key) => {

         let bind: Bind = {
            
            key,
            keyStatus: [],
            scope: scopeName,

            fn: fn!,
            unbind: function() {
                let i = scope.binds.indexOf(bind);
                scope.binds.splice(i, 1);
            },

            once: once!,
            lastPressed: -sensitive,


         };

         key.forEach(key => {
            let status: Record<string, boolean> = {}
            key.forEach(key => {
               status[key] = false;
            })
            bind.keyStatus.push(status);
         })

         scope.binds.push(bind);

         binds.push(bind);

      })

   })

   if (binds.length == 1) return binds[0];

   binds.unbind = function() {
      binds.forEach(bind => bind.unbind())
   }

   return binds;

});
inputs.once = <INPUTS>(function(keys, options, fn) {

   let analysis = inputs.analysisInput(keys, options, fn);
   
   analysis.options.once = true;

   return inputs(analysis.keys, analysis.options, analysis.fn);
   
})

inputs.unbind = function(keys, options) {

   // ()                    => unbind everything
   // ('*')                 => unbind everything
   // ('a s d f')           => unbind 'a s d f' under all scopes
   // ('a s d f', 'system') => unbind 'a s d f' under scope [system]
   // ('a s d f', '*')      => unbind 'a s d f' under all scopes
   // ('*', 'system')       => unbind everything under scope [system]

   let {splitAndTrim, standardizeKeys} = inputs;
   let first = keys;

   first ??= '*'
   options ??= '*';

   if (typeof first == 'string')    {first = [first]}
   else if (!Array.isArray(first))  {first = [first]}

   let isStringArray = first.some(e => typeof e === 'string')
   let isBindArray = !isStringArray;

   if (isBindArray) {

      let binds= first.flat() as Bind[];
      binds.forEach(bind => bind.unbind())
      return;

   }

   if (typeof options == 'string') {options = {scopes: [options]}}
   else if (Array.isArray(options)) {options = {scopes: options}}
   
   options.scopes ??= '*';
   options = {...inputs.default, ...options};

   let {split, scopes, wildcard} = options;

   
   
   scopes = splitAndTrim(scopes!, ',');
   
   keys = first
      .flat()
      .map(key => splitAndTrim(<string>key, split))
      .flat()
      .map(key => key.replace(/^$/, <string>wildcard));

   let stdKeys = standardizeKeys(keys, options);


   for (let scopeName in inputs.scopes) {

      let allScope = scopes.includes('*')
      let currentScope = scopes.includes(scopeName);

      if (!currentScope && !allScope) continue;

      let scope = inputs.scopes[scopeName];
      let binds = scope.binds;

      for (let i = binds.length - 1; i >= 0; i--) {

         let bind = binds[i];
         for (let j = 0; j < stdKeys.length; j++) {
            
            let stdKey = JSON.stringify(stdKeys[j]);
            let wildcard = JSON.stringify([['wildcard']])
            let bindKey = JSON.stringify(bind.key);

            let isWildCard = stdKey === wildcard;
            let isBindKey = stdKey === bindKey;

            if (isWildCard || isBindKey) bind.unbind()
            
         }

      };
      
   }




}

inputs.sensitive = 300;
inputs.keys = {}
inputs.scopes = {}
inputs.scope = [];
inputs.default = {
   scopes: ['*', 'default'],
   split: ',',
   modify: '+',
   wildcard: '*',
   sequence: ' ',
   once: false,
}

inputs.init = function() {
   
   let {onkey, onkeyup, onmouse, onmousemove, onmouseup, ontouch, onwheel} = inputs;

   document.addEventListener('keydown', onkey)
   document.addEventListener('keyup', onkeyup)
   document.addEventListener('mousemove', onmousemove);
   document.addEventListener('mousedown',  onmouse)
   document.addEventListener('mouseup',  onmouseup)
   document.addEventListener('touchstart', ontouch)
   document.addEventListener('wheel', onwheel)
   window.addEventListener('blur', () => inputs.keys = {})

   let scopes = this.default.scopes;
   this.addScope(scopes);

}
inputs.splitAndTrim = function(value, split) {

   split ??= inputs.default.split;
   if (typeof value == 'string') value = [value]

   return value
      .map(v => v.split(split!))
      .flat()
      .map(v => v.trim())

}
inputs.standardizeKey = function(key) {
   return key
      .toLowerCase()
      .replaceAll('ctrl', 'control')
      .replaceAll('esc', 'escape')
      .trim();
}
inputs.standardizeKeys = function(keys, options) {

   let isString = typeof keys == 'string'

   options ??= inputs.default;
   options = {...inputs.default, ...options}
   let {sequence, modify, wildcard} = options;

   if (typeof keys == 'string') keys = [keys];

   let stdKeys = keys.map(key => {
      
      // for case modify = "+", sequence = " "
      // example: "a +b + c+ d".split(sequence)
      if (sequence == ' ') sequence = RegExp(`(?<!\\${modify}) (?!\\${modify})`)

      return key
         .replaceAll(wildcard!, 'wildcard')
         .split(sequence!)
         .filter(e=>e!='')
         .map(e => e.trim())
         .map((key) => key
            .split(modify!)
            .filter(e=>e!='')
            .map(e => e.trim())
            .map(e => inputs.standardizeKey(e))
         );

   })

   if (isString) return stdKeys[0];
   return stdKeys
   
}
inputs.analysisInput = function(first, second, third) {

   let {splitAndTrim} = inputs;

   let keys: Key[];
   let fn: Fn;
   let options: Options; 

   // keys
   if (typeof first == 'string') {keys = [first];}
   else                          {keys = first}

   // fn
   if (typeof second == 'function') {fn = second}
   else if (typeof third == 'function') {fn = third;}
   else {throw new Error('Please include a function to bind')}

   // options
   if (typeof second == 'string')  {options = {scopes: [second]}}
   else if (Array.isArray(second)) {options = {scopes: second}}
   else if (typeof second == 'object') {options = second}

   options ??= inputs.default;
   options = {...inputs.default, ...options}
   let {scopes, split, modify, sequence, wildcard, once} = options;

   keys = splitAndTrim(keys, split);
   scopes = splitAndTrim(scopes!, ',')

   return {
      keys, options: {
         scopes: scopes!,
         split: split!,
         modify: modify!,
         sequence: sequence!,
         wildcard: wildcard!,
         once: once!
      }, fn
   }

}

inputs.onkey = (ev) => {

   ev.preventDefault();

   let key = ev.key.toLowerCase()
      .replace('arrow', '')
      .replace(/^\ $/,'space')
      .replace('altgraph', 'alt')
   let code = ev.code.toLowerCase();

   let codeToKey: Record<string, string> = {
      "backquote": "`",
      "digit1": "1",
      "digit2": "2",
      "digit3": "3",
      "digit4": "4",
      "digit5": "5",
      "digit6": "6",
      "digit7": "7",
      "digit8": "8",
      "digit9": "9",
      "digit0": "0",
      "minus": "-",
      "equal": "=",
      "bracketleft": "[",
      "bracketright": "]",
      "semicolon": ";",
      "quote": "'",
      "backslash": "\\",
      "comma": ",",
      "period": ".",
      "slash": "/",
      "intlbackslash": "\\"
   }
   let shiftKey = ev.shiftKey;
   let noShiftKey = codeToKey[code];

   let isModifyKey = (key + 'right' == code || key + 'left' == code);
   let isNumKey = ('digit' + key == code || 'numpad' + key == code)
   let isShiftKey = shiftKey && noShiftKey;
   let isSpecialKey = isModifyKey || isNumKey || isShiftKey;

   if (isSpecialKey) {inputs.keys[code] = true;}
   if (isShiftKey && code.match('digit')) {
      let num = code.replace('digit', '')
      inputs.keys[num] = true;
   }
   inputs.keys[key] = true;

   inputs.oninput(ev, key, isSpecialKey ? code : undefined)
   
}
inputs.oninput = (ev, key, code) => {

   let wheelevent = ev instanceof WheelEvent;
   if (!wheelevent) ev.preventDefault();
   
   for (let scopeName in inputs.scopes) {

      let scope = inputs.scopes[scopeName];

      if (!scope.active) continue;

      // check within scope's keys
      let scopeKeys = Object.keys(scope.keys);
      let withinScopeKeys = false;;
      if (scopeKeys.length === 0) withinScopeKeys = true;
      if (scopeKeys.includes(key)) withinScopeKeys = true;
      if (code !== undefined && scopeKeys.includes(code)) withinScopeKeys = true;
      if (withinScopeKeys === false) continue;

      let keyAlias = scope.keys[key] ?? key;
      let codeAlias: Key | undefined;
      if (code !== undefined) codeAlias = scope.keys[code] ?? code;

      for (let k = scope.binds.length - 1; k >=0; k--) {

         let bind = scope.binds[k];
         let {keyStatus, once, fn, lastPressed, unbind} = bind;

         // clear key status after 300ms (inputs.sensitive)
         let last = lastPressed;
         let now = performance.now();
         bind.lastPressed = now;

         if (now - last > inputs.sensitive) {
            keyStatus.forEach(sequence => {
               for (let modify in sequence) {
                  sequence[modify] = false;
               }
            })
         }

         let sequences = keyStatus;
         let sequenceTotal = sequences.length;
         let sequenceCount = 0;

         for (let i = 0; i < sequences.length; i++) {

            let sequence = sequences[i];
            
            let modifies = sequence;
            let modifyTotal = Object.keys(sequence).length;
            let modifyCount = 0;

            let keySet = false;

            for (let modify in modifies) {

               if (inputs.keys[modify] || modify == 'wildcard') modifies[modify] = true;

               if (['wildcard', keyAlias, codeAlias].includes(modify)) keySet = true;
               // if (modify === keyAlias)       {modifies[modify] = true; keySet = true}
               // else if (modify === codeAlias) {modifies[modify] = true; keySet = true}

               if (modifies[modify] == true) modifyCount++
               
            }

            let modifiesComplete = modifyTotal == modifyCount

            if (modifiesComplete) {

               sequenceCount++

            } else if (!keySet) {

               break

            }

         }

         let sequenceComplete = sequenceCount == sequenceTotal

         if (sequenceComplete) {

            fn();
            if (once) unbind();

         }

      }

   }

}
inputs.onkeyup = (ev) => {

   ev.preventDefault();

   let key = ev.key.toLowerCase()
      .replace('arrow', '')
      .replace(/^\ $/,'space')
      .replace('altgraph', 'alt')
   let code = ev.code.toLowerCase();

   let codeToKey: Record<string, string> = {
      "backquote": "`",
      "digit1": "1",
      "digit2": "2",
      "digit3": "3",
      "digit4": "4",
      "digit5": "5",
      "digit6": "6",
      "digit7": "7",
      "digit8": "8",
      "digit9": "9",
      "digit0": "0",
      "minus": "-",
      "equal": "=",
      "bracketleft": "[",
      "bracketright": "]",
      "semicolon": ";",
      "quote": "'",
      "backslash": "\\",
      "comma": ",",
      "period": ".",
      "slash": "/",
      "intlbackslash": "\\"
   }
   let shiftKey = ev.shiftKey;
   let noShiftKey = codeToKey[code];

   let isModifyKey = (key + 'right' == code || key + 'left' == code);
   let isNumKey = ('digit' + key == code || 'numpad' + key == code)
   let isShiftKey = shiftKey && noShiftKey;
   let isSpecialKey = isModifyKey || isNumKey || isShiftKey;

   if (isSpecialKey) {

      delete inputs.keys[code];

      let a: string;
      let b: string;
      if (isModifyKey) {
         a = key + 'right';
         b = key + 'left';
      }
      if (isNumKey) {
         a = 'digit' + key;
         b = 'numpad' + key;
      }
      if (isShiftKey && code.match('digit')) {
         let num = code.replace('digit', '');
         delete inputs.keys[num];
      }

      if (!inputs.keys[a!] && !inputs.keys[b!]) delete inputs.keys[key]
      
   } else {

      delete inputs.keys[key]

   }

   if (key == 'shift') {

      let keys = `~!@#$%^&*()_+{}:"|<>?`;
      for(let i = 0; i < keys.length; i++) {
         let k = keys[i];
         delete inputs.keys[k];
      }
      delete inputs.keys.shift
      delete inputs.keys.shiftright
      delete inputs.keys.shiftleft

   }
   
}
inputs.onwheel = (ev) => {

   let key = 'wheel' + (ev.deltaY < 0 ? 'up' : 'down');
   
   inputs.keys[key] = true;
   setTimeout(() => delete inputs.keys[key], inputs.sensitive)

   inputs.oninput(ev, key)
   
}
inputs.onmousemove = (ev) => {
   let {mouse} = inputs;
   let {offsetX, offsetY, clientX, clientY, pageX, pageY, screenX, screenY} = ev;
   mouse.offsetX = offsetX;
   mouse.offsetY = offsetY;
   mouse.clientX = clientX;
   mouse.clientY = clientY;
   mouse.pageX = pageX;
   mouse.pageY = pageY;
   mouse.screenX = screenX;
   mouse.screenY = screenY;
}
inputs.onmouse = (ev) => {

   if (inputs.touch) return;
   inputs.touch = false;
   inputs.mouses = ev.buttons;

   let buttonmap = ['left', 'wheel', 'right', 'back', 'forward'];
   let key = 'mouse' + buttonmap[ev.button];

   inputs.keys[key] = true;

   inputs.oninput(ev, key);

}
inputs.onmouseup = (ev) => {

   inputs.mouses = ev.buttons;

   let buttonmap = ['left', 'wheel', 'right', 'back', 'forward'];
   let key = 'mouse' + buttonmap[ev.button];

   delete inputs.keys[key];

}
inputs.ontouch = (ev) => {
   inputs.touch = true;
}


inputs.mouse = {
   get left() {return Boolean(inputs.mouses & 1)},
   get right() {return Boolean(inputs.mouses & 2)},
   get wheel() {return Boolean(inputs.mouses & 4)},
   get back() {return Boolean(inputs.mouses & 8)},
   get forward() {return Boolean(inputs.mouses & 16)},
   get x() {return inputs.mouse.clientX },
   get y() {return inputs.mouse.clientY },
   clientX: null,
   clientY: null,
   offsetX: null,
   offsetY: null,
   pageX: null,
   pageY: null,
   screenX: null,
   screenY: null,
}
Object.defineProperty(inputs, 'scope', {
   get: function() {

      return inputs.getScope();

   },
   set: function(scopes: Scope | Scope[]) {

      inputs.setScope(scopes);

   }
})

inputs.addScope = (scopeName, keys, split) => {

   keys ??= {}
   split ??= inputs.default.split;

   let {splitAndTrim, standardizeKey} = inputs;

   if (typeof scopeName == 'string') scopeName = [scopeName]

   scopeName.forEach(scopeName => {

      inputs.default.scopes = [scopeName];

      let scope: ScopeClass;
      scope ??= inputs.scopes[scopeName] ??= {
         active: true,
         binds: [],
         keys: {}
      }
   
      if (typeof keys == 'string') keys = [keys];
   
      if (Array.isArray(keys)) {
   
         keys = splitAndTrim(keys, split);
         keys.forEach(key => {
            key = standardizeKey(key);
            scope.keys[key] = key;
         })
         return;
   
      }
   
      for (let key in keys) {
         let alias = keys[key];
         key = standardizeKey(key);
         scope!.keys[key] = alias;
      }

   })


}
inputs.removeScope = (scopes) => {

   scopes = inputs.splitAndTrim(scopes);
   scopes.forEach(name => {
      delete inputs.scopes[name];
   })

}
inputs.scopeOn = (scopes) => {
   scopes = inputs.splitAndTrim(scopes);
   scopes.forEach(scopeName => {
      let scope = inputs.scopes[scopeName];
      if (!scope) inputs.addScope(scopeName);
      inputs.scopes[scopeName].active = true
   })
}
inputs.scopeOff = (scopes) => {
   scopes = inputs.splitAndTrim(scopes);
   scopes.forEach(scopeName => {
      let scope = inputs.scopes[scopeName];
      if (!scope) inputs.addScope(scopeName);
      inputs.scopes[scopeName].active = false
   })
}
inputs.scopeToggle = (scopes) => {
   scopes = inputs.splitAndTrim(scopes);
   scopes.forEach(scopeName => {
      let scope = inputs.scopes[scopeName];
      if (scope) scope.active = !scope.active;
      inputs.addScope(scopeName);
   })
}
inputs.getScope = () => {

   let scopes:Scope[] = [];
   for (let name in inputs.scopes) {
      if (inputs.scopes[name].active) scopes.push(name);
   }
   return scopes;

}
inputs.setScope = (scopes) => {
   
   for (let name in inputs.scopes) {
      let scope = inputs.scopes[name];
      scope.active = false;
   }

   inputs.scopes['*'].active = true;

   scopes = inputs.splitAndTrim(scopes) as Scope[];
   if (!Array.isArray(scopes)) console.error(`Assign only String or Array<String> to inputs.scope`)

   scopes.forEach(name => {
      let scope = inputs.scopes[name];
      if (!scope) inputs.addScope(name);
      inputs.default.scopes = [name];
      inputs.scopes[name].active = true;
   })
   
}

inputs.init();

export default inputs