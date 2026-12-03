export interface Page { pid:number; vpn:number; frame:number|null; loaded:number; accessed:number; dirty:boolean; ref:boolean; words:Record<string,number> }
export interface Tlb { pid:number; vpn:number; frame:number; accessed:number }
export interface Job { id:number; pid:number; device:string; operation:string; start:number; end:number; vpn?:number; offset?:number; write?:boolean; value?:number; file?:string }
export interface VFile { name:string; blocks:number[]; bytes:number; owner:string }
export interface SystemExtra {
 power:'ON'|'OFF'|'BOOTING'; bootStage:number; bootAt:number; bootHistory:string[];
 traceInstructions:boolean; pages:Page[]; tlb:Tlb[]; tlbHits:number; tlbMisses:number; accesses:number; faults:number; evictions:number; writebacks:number; policy:'FIFO'|'LRU'|'CLOCK'; hand:number;
 lastTranslation:{pid:number; address:number; vpn:number; offset:number; frame:number|null; outcome:string; value?:number}|null;
 jobs:Job[]; jobId:number; ioDone:number; interrupts:number; lastInterrupt:string; mode:'USER'|'KERNEL'; kernelUntil:number;
 files:VFile[]; disk:(string|null)[]; diskHead:number; diskMoves:number; diskHistory:number[]; deadlocked:number[]; memoryHistory:{t:number;used:number;faults:number}[];
 sync:{counter:number; reads:[number,number]; stage:number; locked:boolean; expected:number; active:boolean; result:string};
}
export function newExtra():SystemExtra {return {power:'ON',bootStage:6,bootAt:0,bootHistory:[],traceInstructions:false,pages:[],tlb:[],tlbHits:0,tlbMisses:0,accesses:0,faults:0,evictions:0,writebacks:0,policy:'LRU',hand:0,lastTranslation:null,jobs:[],jobId:1,ioDone:0,interrupts:0,lastInterrupt:'—',mode:'USER',kernelUntil:0,files:[],disk:Array(48).fill(null),diskHead:0,diskMoves:0,diskHistory:[0],deadlocked:[],memoryHistory:[],sync:{counter:0,reads:[0,0],stage:0,locked:false,expected:2,active:false,result:'Idle'}}}
