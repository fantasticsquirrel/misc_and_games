package com.littlegamehub.lanhost;
import org.junit.Test;
import static org.junit.Assert.*;
import java.io.*;
public class FrameCodecTest {
 @Test public void roundTripAndFragmentation() throws Exception {
   ByteArrayOutputStream bytes=new ByteArrayOutputStream();FrameCodec.write(bytes,"{\"id\":\"test\",\"unicode\":\"✓\"}");
   InputStream one=new FilterInputStream(new ByteArrayInputStream(bytes.toByteArray())) { public int read(byte[] b,int o,int l)throws IOException{return super.read(b,o,Math.min(l,1));} };
   assertEquals("{\"id\":\"test\",\"unicode\":\"✓\"}",FrameCodec.read(one));
 }
 @Test public void rejectsInvalidLengthsTruncationAndEncoding() throws Exception {
   byte[][] invalid={ {0,0,0,0},{-1,-1,-1,-1},{0,1,0,1},{0,0,0,2,65},{0,0,0,1,(byte)0xff} };
   for(byte[] b:invalid){try{FrameCodec.read(new ByteArrayInputStream(b));fail("accepted invalid frame");}catch(IOException expected){}}
 }
 @Test public void limitsWrites() throws Exception {try{FrameCodec.write(new ByteArrayOutputStream(),"x".repeat(FrameCodec.MAX_BYTES+1));fail();}catch(IOException expected){}}
}
