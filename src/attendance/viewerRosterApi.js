// A server-authorized, paginated read-only data source. No write operations.
export async function readViewerRoster(client,kind,{sessionId=null,from=null,to=null}={}){
  const out=[];
  const query=async(start,end)=>{
    for(let offset=0;offset<150000;offset+=700){
      const {data,error}=await client.rpc('bes_viewer_roster_read',{p_kind:kind,p_session_id:sessionId,p_from:start,p_to:end,p_offset:offset});
      if(error)throw error;
      const rows=Array.isArray(data)?data:[];
      out.push(...rows);
      if(rows.length<700)return;
    }
    throw Error('Dữ liệu quá lớn; hãy thu hẹp khoảng ngày.');
  };
  if(kind==='records'&&!sessionId&&from&&to){
    let start=from;
    while(start<=to){
      const d=new Date(start+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+92);
      const end=d.toISOString().slice(0,10)>to?to:d.toISOString().slice(0,10);
      await query(start,end);
      d.setTime(Date.parse(end+'T00:00:00Z'));d.setUTCDate(d.getUTCDate()+1);start=d.toISOString().slice(0,10);
    }
  }else await query(from,to);
  return out;
}
