// Ícono de la app web.  uso: mkicon salida.png tamaño
#import <AppKit/AppKit.h>
int main(int argc,char**argv){@autoreleasepool{
  int s=atoi(argv[2]);
  NSBitmapImageRep*r=[[NSBitmapImageRep alloc]initWithBitmapDataPlanes:NULL pixelsWide:s pixelsHigh:s bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSCalibratedRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
  [NSGraphicsContext saveGraphicsState];[NSGraphicsContext setCurrentContext:[NSGraphicsContext graphicsContextWithBitmapImageRep:r]];
  NSGradient*g=[[NSGradient alloc]initWithColors:@[[NSColor colorWithRed:.23 green:.11 blue:.24 alpha:1],[NSColor colorWithRed:.04 green:.03 blue:.05 alpha:1]]];
  [g drawInRect:NSMakeRect(0,0,s,s) angle:-90];
  NSGradient*b=[[NSGradient alloc]initWithColors:@[[NSColor whiteColor],[NSColor colorWithRed:.88 green:.76 blue:.92 alpha:1],[NSColor colorWithRed:1 green:.37 blue:.68 alpha:1],[NSColor colorWithRed:.25 green:.2 blue:.55 alpha:1]]];
  NSBezierPath*c=[NSBezierPath bezierPathWithOvalInRect:NSMakeRect(s*.2,s*.2,s*.6,s*.6)];
  [b drawInBezierPath:c relativeCenterPosition:NSMakePoint(-.35,.4)];
  NSDictionary*a=@{NSFontAttributeName:[NSFont systemFontOfSize:s*.30 weight:NSFontWeightBold],NSForegroundColorAttributeName:[NSColor colorWithRed:.1 green:.03 blue:.08 alpha:.85]};
  NSString*t=@"L"; NSSize ts=[t sizeWithAttributes:a];
  [t drawAtPoint:NSMakePoint((s-ts.width)/2,(s-ts.height)/2) withAttributes:a];
  [NSGraphicsContext restoreGraphicsState];
  [[r representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:@(argv[1]) atomically:YES];
}}
