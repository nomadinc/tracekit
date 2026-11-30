/** Request-local timings only. Names are fixed by the server, never source IDs. */
export class ReportingTiming {
  private readonly values=new Map<string,{duration:number;count:number}>();
  async measure<T>(name:string,read:()=>Promise<T>):Promise<T>{
    const started=performance.now();
    try{return await read();}finally{
      const prior=this.values.get(name)??{duration:0,count:0};
      this.values.set(name,{duration:prior.duration+performance.now()-started,count:prior.count+1});
    }
  }
  header(){return Array.from(this.values).map(([name,value])=>`${name};dur=${value.duration.toFixed(1)};desc="${value.count} calls; overlapping work may be included"`).join(', ');}
}
